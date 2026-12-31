import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { anthropic } from "./client";
import { configFor, requestParams, usageFrom, type AiUsage, type ModelConfig } from "./usage";
import type { ContentFlag, FlagResult } from "@/lib/db/schema";

export type BookToAssess = {
  title: string;
  authors: string[];
  isbn13?: string | null;
  publisher?: string | null;
  publishedYear?: number | null;
  genre?: string | null;
  description?: string | null;
};

const Verdict = z.object({
  key: z.string(),
  applies: z.boolean().describe("True if the flag's criteria are met for this book"),
  confidence: z.number().min(0).max(1).describe("How well you know this specific book"),
  note: z.string().describe("One sentence: what in the book triggers it, or empty if it doesn't apply"),
});

const Assessment = z.object({
  bookIndex: z.number().int(),
  known: z.boolean().describe("Whether you recognise this specific book well enough to judge it"),
  verdicts: z.array(Verdict),
});

const Batch = z.object({ assessments: z.array(Assessment) });

const SYSTEM = `You review books for a family library and report, for each enabled content flag, whether the book meets that flag's criteria.
Use what you know about the actual book (its plot, themes and reputation), plus the supplied metadata.
Be factual, not moralising. If you do not know the book well, say so with low confidence rather than guessing from the title.
Mark a flag as applying only when the criteria are clearly met for the book as a whole, not for a passing mention.
Return one assessment per book and one verdict per flag.`;

/** Assess a batch of books (max ~10) against the enabled flags. Returns results in input order. */
export type Assessment = { results: FlagResult[]; known: boolean };

export async function assessContent(
  books: BookToAssess[],
  flags: ContentFlag[],
  config?: Partial<ModelConfig> | null,
): Promise<{ assessments: Assessment[]; usage: AiUsage | null }> {
  if (!books.length || !flags.length) return { assessments: books.map(() => ({ results: [], known: false })), usage: null };
  const cfg = configFor("assess", config);
  const params = requestParams(cfg);
  const started = Date.now();

  const flagText = flags.map((f) => `- ${f.key}: ${f.label}. Criteria: ${f.criteria}`).join("\n");
  const bookText = books
    .map((b, i) => {
      const parts = [
        `Book ${i}: "${b.title}" by ${b.authors.join(", ") || "unknown"}`,
        b.isbn13 ? `ISBN ${b.isbn13}` : "",
        b.publisher ? `${b.publisher}${b.publishedYear ? ` ${b.publishedYear}` : ""}` : "",
        b.genre ? `Genre: ${b.genre}` : "",
        b.description ? `Description: ${b.description.slice(0, 1200)}` : "",
      ].filter(Boolean);
      return parts.join("\n");
    })
    .join("\n\n");

  const response = await anthropic().messages.parse({
    ...params,
    max_tokens: 16000,
    output_config: { ...params.output_config, format: zodOutputFormat(Batch) },
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: `Enabled flags:\n${flagText}\n\nBooks:\n${bookText}\n\nAssess every book against every flag.`,
      },
    ],
  });
  if (response.stop_reason === "refusal") throw new Error("The model declined to assess these books.");
  const parsed = response.parsed_output;
  if (!parsed) throw new Error("Could not parse the content assessment.");

  const usage = usageFrom("assess", cfg, response.usage, Date.now() - started, books.length);
  const labels = new Map(flags.map((f) => [f.key, f.label]));
  const assessments = books.map((_, i) => {
    const a = parsed.assessments.find((x) => x.bookIndex === i);
    if (!a) return { results: [], known: false };
    const results: FlagResult[] = flags.map((f) => {
      const v = a.verdicts.find((x) => x.key === f.key);
      return {
        key: f.key,
        label: labels.get(f.key) ?? f.key,
        applies: v?.applies ?? false,
        confidence: v?.confidence ?? 0,
        note: v?.note ?? "",
      };
    });
    return { results, known: a.known };
  });
  return { assessments, usage };
}

import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { anthropic, imageBlock, type ImageInput } from "./client";
import { configFor, requestParams, usageFrom, type AiUsage, type ModelConfig } from "./usage";
import { searchByTitleAuthor, lookupIsbn, type BookMetadata } from "@/lib/books/metadata";

const SeenBook = z.object({
  title: z.string().describe("Best reading of the title. Keep original language."),
  authors: z.array(z.string()).describe("Author names as printed, empty if not visible"),
  illustrator: z.string().nullable().describe("Illustrator if credited on the cover or spine, else null"),
  isbn: z.string().nullable().describe("ISBN if a barcode label or number is legible, else null"),
  publisher: z.string().nullable(),
  format: z.enum(["hardcover", "paperback", "unknown"]),
  confidence: z.number().min(0).max(1).describe("How sure you are this title/author is correct"),
});

const Identification = z.object({
  books: z.array(SeenBook),
  notes: z.string().describe("One short sentence the user should double-check, or empty"),
});

/** Verbose variant kept for the cost experiment (adds literal text and position per book). */
const SeenBookVerbose = SeenBook.extend({
  visibleText: z.string().describe("The literal text you can read on the spine or cover"),
  positionHint: z.string().describe("Where in the image, e.g. '3rd from left, top shelf'"),
});
const IdentificationVerbose = z.object({ books: z.array(SeenBookVerbose), notes: z.string() });

export type SeenBook = z.infer<typeof SeenBook>;

export type IdentifiedBook = SeenBook & {
  metadata: BookMetadata | null;
  imageIndex: number;
};

const SYSTEM = `You catalogue books for a home library from photos.
Each photo shows one or more physical books: a cover, a single spine, or a whole shelf of spines.
List every distinct physical book you can see. Read spines carefully, including vertical and upside-down text.
When a title is partially hidden, infer the most likely real published book and lower your confidence.
Never invent books that are not in the image. Do not merge two different volumes into one entry.
Series volumes count as separate books.`;

export type IdentifyOptions = { config?: Partial<ModelConfig> | null; verbose?: boolean; enrich?: boolean };

export async function identifyBooksInImage(
  img: ImageInput,
  imageIndex: number,
  opts: IdentifyOptions = {},
): Promise<{ books: IdentifiedBook[]; notes: string; usage: AiUsage }> {
  const cfg = configFor("identify", opts.config);
  const params = requestParams(cfg);
  const started = Date.now();
  const response = await anthropic().messages.parse({
    ...params,
    max_tokens: 16000,
    output_config: { ...params.output_config, format: zodOutputFormat(opts.verbose ? IdentificationVerbose : Identification) },
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: [imageBlock(img), { type: "text", text: "Identify every book in this photo." }],
      },
    ],
  });

  if (response.stop_reason === "refusal") {
    throw new Error("The model declined to process this image.");
  }
  const parsed = response.parsed_output;
  if (!parsed) throw new Error("Could not parse the identification result.");
  const usage = usageFrom("identify", cfg, response.usage, Date.now() - started, 1);

  if (opts.enrich === false) {
    return { books: parsed.books.map((b) => ({ ...b, metadata: null, imageIndex })), notes: parsed.notes, usage };
  }

  // Enrich with catalogue data, a few at a time.
  const enriched: IdentifiedBook[] = [];
  const queue = [...parsed.books];
  const workers = Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const seen = queue.shift()!;
      let metadata: BookMetadata | null = null;
      try {
        if (seen.isbn) metadata = await lookupIsbn(seen.isbn);
        if (!metadata && seen.title) metadata = await searchByTitleAuthor(seen.title, seen.authors[0] ?? null);
      } catch {
        metadata = null;
      }
      enriched.push({ ...seen, metadata, imageIndex });
    }
  });
  await Promise.all(workers);

  // Keep the model's left-to-right order.
  const order = new Map(parsed.books.map((b, i) => [b.title + "|" + b.authors.join(), i]));
  enriched.sort((a, b) => (order.get(a.title + "|" + a.authors.join()) ?? 0) - (order.get(b.title + "|" + b.authors.join()) ?? 0));
  return { books: enriched, notes: parsed.notes, usage };
}

export async function identifyBooks(
  images: ImageInput[],
  opts: IdentifyOptions = {},
): Promise<{ books: IdentifiedBook[]; notes: string[]; usage: AiUsage[] }> {
  const results = await Promise.all(images.map((img, i) => identifyBooksInImage(img, i, opts)));
  return {
    books: results.flatMap((r) => r.books),
    notes: results.map((r) => r.notes).filter(Boolean),
    usage: results.map((r) => r.usage),
  };
}

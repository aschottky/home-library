import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { anthropic, imageBlock, type ImageInput } from "./client";
import { configFor, requestParams, usageFrom, type AiUsage } from "./usage";
import { normalizeIsbn } from "@/lib/books/metadata";

const Read = z.object({
  isbns: z.array(z.string()).describe("Every ISBN printed in the image, digits only (10 or 13), most prominent first"),
  title: z.string().nullable().describe("Book title if visible, else null"),
  authors: z.array(z.string()).describe("Author names if visible"),
});

const SYSTEM = `You read book covers. Find any ISBN printed as text (often near the barcode, e.g. "ISBN 1-56156-954-2" or "ISBN 978-0-14-312774-1").
Return the digits only, keeping a trailing X. Ignore UPC/EAN numbers under the barcode unless they begin with 978 or 979.
If no ISBN is printed, return an empty list. Also return the title and authors when they are visible.`;

export async function readIsbnFromImage(img: ImageInput): Promise<{ isbns: string[]; title: string | null; authors: string[]; usage: AiUsage }> {
  const cfg = configFor("identify");
  const params = requestParams(cfg);
  const started = Date.now();
  const response = await anthropic().messages.parse({
    ...params,
    max_tokens: 2000,
    output_config: { ...params.output_config, format: zodOutputFormat(Read) },
    system: SYSTEM,
    messages: [{ role: "user", content: [imageBlock(img), { type: "text", text: "Read the ISBN on this book." }] }],
  });
  if (response.stop_reason === "refusal") throw new Error("The model declined to process this image.");
  const parsed = response.parsed_output;
  if (!parsed) throw new Error("Could not read the image.");
  const isbns = parsed.isbns.map((s) => normalizeIsbn(s)).filter((s): s is string => Boolean(s));
  return { isbns: Array.from(new Set(isbns)), title: parsed.title, authors: parsed.authors, usage: usageFrom("identify", cfg, response.usage, Date.now() - started, 1) };
}

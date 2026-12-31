import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { anthropic, imageBlock, type ImageInput } from "./client";
import { configFor, requestParams, usageFrom, type AiUsage, type ModelConfig } from "./usage";

const ShelfRow = z.object({
  rowIndex: z.number().int().describe("0 for the top-most shelf, counting down"),
  label: z.string().describe("Short label like 'Row 1' or 'Top left'"),
  widthFraction: z.number().min(0).max(1).describe("Shelf span as a fraction of the full wall width in the photo"),
  clearanceMm: z.number().nullable().describe("Estimated vertical clearance in mm to the shelf above, null if unknown"),
  isFull: z.boolean().describe("True if the shelf already has books on it"),
  notes: z.string(),
});

const WallAnalysis = z.object({
  shelves: z.array(ShelfRow),
  columns: z.number().int().describe("How many vertical bays/columns of shelving the wall has"),
  estimatedWallWidthMm: z.number().nullable().describe("Best estimate of wall width in mm if a reference object is visible, else null"),
  notes: z.string(),
});

export type WallAnalysis = z.infer<typeof WallAnalysis>;

const SYSTEM = `You help plan a home library. The photo shows a wall of bookshelves, possibly still under construction or empty.
Count every horizontal shelf surface a book can stand on. Number rows from the top. Estimate each shelf's span as a fraction of the wall width in the image.
Use a visible reference (a door, a standard book ~200 mm tall, a person) to estimate sizes; when you can't, return null rather than guess.
Be conservative and say what you are unsure about in notes.`;

export async function analyzeWall(
  img: ImageInput,
  knownWidthMm?: number | null,
  config?: Partial<ModelConfig> | null,
): Promise<{ analysis: WallAnalysis; usage: AiUsage }> {
  const hint = knownWidthMm ? `The wall is ${knownWidthMm} mm wide in total.` : "The wall width is unknown.";
  const cfg = configFor("wall", config);
  const params = requestParams(cfg);
  const started = Date.now();
  const response = await anthropic().messages.parse({
    ...params,
    max_tokens: 16000,
    output_config: { ...params.output_config, format: zodOutputFormat(WallAnalysis) },
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: [imageBlock(img), { type: "text", text: `${hint} Describe the shelves on this wall.` }],
      },
    ],
  });
  if (response.stop_reason === "refusal") throw new Error("The model declined to process this image.");
  if (!response.parsed_output) throw new Error("Could not parse the wall analysis.");
  return { analysis: response.parsed_output, usage: usageFrom("wall", cfg, response.usage, Date.now() - started, 1) };
}

import Anthropic from "@anthropic-ai/sdk";

export const MODEL = "claude-opus-5-5";

let client: Anthropic | null = null;

export function hasAnthropicKey(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

/**
 * Keys created at organization level (not scoped to a workspace) must send the
 * workspace to bill against. Set ANTHROPIC_WORKSPACE_ID (Console → Settings → Workspaces),
 * or use a key created inside a workspace and leave it unset.
 */
export function anthropic(): Anthropic {
  if (!client) {
    const workspaceId = process.env.ANTHROPIC_WORKSPACE_ID;
    client = new Anthropic({
      defaultHeaders: workspaceId ? { "anthropic-workspace-id": workspaceId } : undefined,
    });
  }
  return client;
}

export type { ImageInput } from "./types";
import type { ImageInput } from "./types";

export function imageBlock(img: ImageInput): Anthropic.ImageBlockParam {
  return { type: "image", source: { type: "base64", media_type: img.mediaType, data: img.base64 } };
}

export function describeApiError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return "Anthropic API key is missing or invalid. Set ANTHROPIC_API_KEY in .env.local.";
  if (err instanceof Anthropic.RateLimitError) return "Anthropic rate limit hit. Try again in a moment.";
  if (err instanceof Anthropic.BadRequestError && err.message.includes("anthropic-workspace-id")) {
    return "The Anthropic key is organization-level. Set ANTHROPIC_WORKSPACE_ID (Console → Settings → Workspaces) or use a key created inside a workspace.";
  }
  if (err instanceof Anthropic.APIError) return `Anthropic API error ${err.status}: ${err.message}`;
  return err instanceof Error ? err.message : "Unknown error";
}

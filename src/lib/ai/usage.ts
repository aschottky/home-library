import type Anthropic from "@anthropic-ai/sdk";

/** USD per million tokens. Keep in sync with https://platform.claude.com/docs/en/about-claude/pricing */
export const PRICING: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  "claude-haiku-4-5": { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 },
};

export type Feature = "identify" | "assess" | "wall" | "categorize";

export type AiUsage = {
  feature: Feature;
  model: string;
  effort: string | null;
  thinking: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
  durationMs: number;
  /** Books or images handled by this call */
  items: number;
};

export type CostSummary = { totalUsd: number; inputTokens: number; outputTokens: number; calls: number };

export function costUsd(model: string, u: Anthropic.Usage): number {
  const p = PRICING[model] ?? PRICING["claude-opus-5-5"];
  const cr = u.cache_read_input_tokens ?? 0;
  const cw = u.cache_creation_input_tokens ?? 0;
  return (u.input_tokens * p.input + u.output_tokens * p.output + cr * p.cacheRead + cw * p.cacheWrite) / 1_000_000;
}

export function usageFrom(feature: Feature, cfg: ModelConfig, u: Anthropic.Usage, durationMs: number, items: number): AiUsage {
  return {
    feature,
    model: cfg.model,
    effort: cfg.effort ?? null,
    thinking: cfg.thinking,
    inputTokens: u.input_tokens,
    outputTokens: u.output_tokens,
    cacheReadTokens: u.cache_read_input_tokens ?? 0,
    cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
    costUsd: costUsd(cfg.model, u),
    durationMs,
    items,
  };
}

export function summarize(usages: AiUsage[]): CostSummary {
  return usages.reduce(
    (a, u) => ({
      totalUsd: a.totalUsd + u.costUsd,
      inputTokens: a.inputTokens + u.inputTokens + u.cacheReadTokens + u.cacheWriteTokens,
      outputTokens: a.outputTokens + u.outputTokens,
      calls: a.calls + 1,
    }),
    { totalUsd: 0, inputTokens: 0, outputTokens: 0, calls: 0 },
  );
}

export const FREE: CostSummary = { totalUsd: 0, inputTokens: 0, outputTokens: 0, calls: 0 };

// ---------- Model configuration ----------

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export type ModelConfig = {
  model: string;
  /** Ignored on models without an effort parameter (Haiku 4.5). */
  effort?: Effort;
  /** "adaptive" lets the model think; "off" disables thinking where the model allows it. */
  thinking: "adaptive" | "off";
};

/**
 * Per-feature defaults. Override with env, e.g. AI_IDENTIFY="claude-sonnet-5-5/low" or
 * AI_ASSESS="claude-sonnet-5-5/low/nothink". Chosen from the cost experiment in scripts/eval-scan.mjs.
 */
export const DEFAULTS: Record<Feature, ModelConfig> = {
  // Measured 2026-10-20: Sonnet 5.5 at low effort matched Opus 5.5 on
  // every fixture at about half the cost. Haiku 4.5 misread most real spines and is not used.
  identify: { model: "claude-sonnet-5-5", effort: "low", thinking: "adaptive" },
  assess: { model: "claude-sonnet-5-5", effort: "low", thinking: "adaptive" },
  wall: { model: "claude-sonnet-5-5", effort: "low", thinking: "adaptive" },
  categorize: { model: "claude-sonnet-5-5", effort: "low", thinking: "adaptive" },
};

export function parseConfig(spec: string | undefined | null, fallback: ModelConfig): ModelConfig {
  if (!spec) return fallback;
  const [model, effort, flag] = spec.split("/");
  if (!model) return fallback;
  const e = effort && ["low", "medium", "high", "xhigh", "max"].includes(effort) ? (effort as Effort) : undefined;
  return { model, effort: e, thinking: flag === "nothink" ? "off" : "adaptive" };
}

const EFFORTS: readonly Effort[] = ["low", "medium", "high", "xhigh", "max"];

/**
 * Keep only a well-formed override naming a model we have pricing for. Anything else is dropped,
 * so a bad request falls back to the server default instead of reaching the API.
 * Routes pass the result only for admins (see isAdmin); everyone else gets the defaults.
 */
export function sanitizeOverride(raw: unknown): Partial<ModelConfig> | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const out: Partial<ModelConfig> = {};
  if (typeof r.model === "string" && r.model in PRICING) out.model = r.model;
  if (typeof r.effort === "string" && (EFFORTS as readonly string[]).includes(r.effort)) out.effort = r.effort as Effort;
  if (r.thinking === "adaptive" || r.thinking === "off") out.thinking = r.thinking;
  return Object.keys(out).length ? out : null;
}

export function configFor(feature: Feature, override?: Partial<ModelConfig> | null): ModelConfig {
  const envKey = `AI_${feature.toUpperCase()}`;
  const base = parseConfig(process.env[envKey], DEFAULTS[feature]);
  if (!override?.model && !override?.effort && !override?.thinking) return base;
  return { model: override.model ?? base.model, effort: override.effort ?? base.effort, thinking: override.thinking ?? base.thinking };
}

/** Translate a ModelConfig into request parameters each model family accepts. */
export function requestParams(cfg: ModelConfig): Pick<Anthropic.MessageCreateParams, "model" | "thinking" | "output_config"> {
  const m = cfg.model;
  const isHaiku = m.startsWith("claude-haiku");
  const isSonnet55 = m.startsWith("claude-sonnet-5-5");
  const isOpus = m.startsWith("claude-opus");
  if (isHaiku) {
    // Haiku 4.5: no effort parameter; thinking only via budget_tokens. Leave it off.
    return { model: m };
  }
  const effort = cfg.effort ? { effort: cfg.effort } : {};
  if (cfg.thinking === "off") {
    if (isSonnet55) return { model: m, thinking: { type: "between_tools" }, output_config: { ...effort } };
    if (isOpus) return { model: m, output_config: { effort: "low" } }; // cannot be disabled on Opus 5.5; lowest effort instead
  }
  return { model: m, thinking: { type: "adaptive" }, output_config: { ...effort } };
}

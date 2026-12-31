import type { FlagResult } from "./db/schema";

/** Starter flags. All off until switched on in Settings. Custom flags can be added there. */
export const DEFAULT_FLAGS: { key: string; label: string; criteria: string }[] = [
  { key: "violence", label: "Graphic violence / gore", criteria: "Detailed, graphic depictions of violence, torture, gore or cruelty." },
  { key: "sexual", label: "Sexual content", criteria: "Explicit sexual scenes or sexually explicit descriptions; not mere romance." },
  { key: "language", label: "Strong language", criteria: "Frequent profanity or crude language." },
  { key: "drugs", label: "Drug or alcohol use", criteria: "Depictions of drug use, drunkenness or substance abuse as a theme." },
  { key: "horror", label: "Horror / frightening", criteria: "Intended to frighten; supernatural horror, dread, disturbing imagery." },
  { key: "self-harm", label: "Suicide / self-harm", criteria: "Suicide, self-harm or eating disorders as a theme." },
  { key: "abuse", label: "Abuse", criteria: "Child abuse, domestic abuse or sexual assault as a theme." },
  { key: "lgbtq", label: "LGBTQ+ themes", criteria: "Same-sex relationships, gender identity or transgender experience as a central theme." },
  { key: "religion", label: "Religious content", criteria: "Religious instruction or strongly religious themes; also anti-religious polemic." },
  { key: "politics", label: "Political content", criteria: "Partisan political argument or activism as the main subject." },
  { key: "occult", label: "Occult / witchcraft", criteria: "Witchcraft, sorcery or occult practice presented approvingly or as a central theme." },
  { key: "death", label: "Death / grief", criteria: "Death of a parent, child or pet, or grief as a central theme." },
];

export function flaggedResults(results: FlagResult[] | null | undefined): FlagResult[] {
  return (results ?? []).filter((r) => r.applies);
}

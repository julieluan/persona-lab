// Realness eval — THREE distinct axes the research insists on separating. Scoring
// is deterministic and tested here; generating the answers (the LLM calls) is the
// caller's job, fed in as AnswerSets.
//
//  A. anti-genericness  — persona answers vs a GENERIC AI's answers. LOWER = better
//     (the persona is individuated, not AI-slop). This is the "17% vs 50%" metric.
//  B. fidelity          — persona answers vs the REAL person's answers. HIGHER = better,
//     normalized by the person's own test-retest consistency (~81% = the ceiling).
//  C. discrimination    — can a human tell it's AI? accuracy <= 0.65 passes (Turing).
//
// A is cheap and always available (you always have a generic baseline). B needs the
// real person's ground-truth (you have it for consented distill; NOT for VC public
// figures). C is the trust-facing north star. A persona can ace A yet fail B — being
// "not generic AI" is not the same as being THIS person. Report all three.

export interface QuestionItem {
  id: string;
  type: 'mcq' | 'fill';
  prompt: string;
  options?: string[];
}

/** id -> chosen option (mcq) or free text (fill). */
export type AnswerSet = Record<string, string>;

/** 0..1 similarity between two free-text answers. */
export type SimilarityFn = (a: string, b: string) => number;

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** default: normalized exact match (good for mcp; strict for fill). */
export const exactSimilarity: SimilarityFn = (a, b) => (norm(a) === norm(b) ? 1 : 0);

/** token Jaccard — a softer default for fill-in answers. */
export const jaccardSimilarity: SimilarityFn = (a, b) => {
  const ta = new Set(norm(a).split(' ').filter(Boolean));
  const tb = new Set(norm(b).split(' ').filter(Boolean));
  if (ta.size === 0 && tb.size === 0) return 1;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter / (ta.size + tb.size - inter);
};

function answerSim(item: QuestionItem, a: string, b: string, simFn: SimilarityFn): number {
  // mcq is always exact (a choice equals a choice or it doesn't)
  return item.type === 'mcq' ? exactSimilarity(a, b) : simFn(a, b);
}

function meanOverItems(
  items: QuestionItem[],
  x: AnswerSet,
  y: AnswerSet,
  simFn: SimilarityFn,
): { mean: number; perItem: Record<string, number> } {
  if (items.length === 0) return { mean: 0, perItem: {} };
  const perItem: Record<string, number> = {};
  let sum = 0;
  for (const it of items) {
    const s = answerSim(it, x[it.id] ?? '', y[it.id] ?? '', simFn);
    perItem[it.id] = s;
    sum += s;
  }
  return { mean: sum / items.length, perItem };
}

// ——— Axis A: anti-genericness (lower is better) ———
export interface AntiGenericResult {
  /** fraction of answers matching the generic AI baseline — the "17%" number. */
  genericOverlap: number;
  perItem: Record<string, number>;
}
export function scoreAntiGeneric(
  persona: AnswerSet,
  generic: AnswerSet,
  items: QuestionItem[],
  simFn: SimilarityFn = exactSimilarity,
): AntiGenericResult {
  const { mean, perItem } = meanOverItems(items, persona, generic, simFn);
  return { genericOverlap: mean, perItem };
}

// ——— Axis B: fidelity to the real person (higher is better) ———
export interface FidelityResult {
  /** raw match rate between persona and the real person. */
  match: number;
  /** match / test-retest ceiling (capped at 1) — the meaningful, comparable number. */
  normalized?: number;
  perItem: Record<string, number>;
}
export function scoreFidelity(
  persona: AnswerSet,
  realPerson: AnswerSet,
  items: QuestionItem[],
  opts: { simFn?: SimilarityFn; testRetest?: number } = {},
): FidelityResult {
  const simFn = opts.simFn ?? exactSimilarity;
  const { mean, perItem } = meanOverItems(items, persona, realPerson, simFn);
  const normalized =
    opts.testRetest && opts.testRetest > 0 ? Math.min(1, mean / opts.testRetest) : undefined;
  return { match: mean, normalized, perItem };
}

/** the person's own two-sitting consistency — the ceiling for axis B (~0.81 typical). */
export function testRetestConsistency(
  sitting1: AnswerSet,
  sitting2: AnswerSet,
  items: QuestionItem[],
  simFn: SimilarityFn = exactSimilarity,
): number {
  return meanOverItems(items, sitting1, sitting2, simFn).mean;
}

// ——— Axis C: human discrimination (Turing) ———
export interface DiscriminationTrial {
  guessedAI: boolean;
  wasAI: boolean;
}
export interface RealnessResult {
  accuracy: number; // discriminator accuracy; 0.5 = pure chance
  n: number;
  passes: boolean; // <= threshold
}
export function scoreRealness(trials: DiscriminationTrial[], threshold = 0.65): RealnessResult {
  if (trials.length === 0) return { accuracy: 0, n: 0, passes: false };
  const correct = trials.filter((t) => t.guessedAI === t.wasAI).length;
  const accuracy = correct / trials.length;
  return { accuracy, n: trials.length, passes: accuracy <= threshold };
}

// ——— Axis C, the放行 GATE: item-level 2AFC (forced choice) ———
// Shown the REAL person's answer + the agent's to one question, the discriminator
// picks which is the human. accuracy → 0.5 means perfectly fooled. This is the only
// ruler that GATES release (cleaner & harder to game than whole-transcript Likert);
// the multi-turn contradiction scan and pressure-split tells below DIAGNOSE only.
export interface ForcedChoiceTrial {
  pickedReal: boolean; // discriminator correctly fingered the real human
}
export interface TwoAFCResult {
  accuracy: number;
  n: number;
  passes: boolean;
}
export function score2AFC(trials: ForcedChoiceTrial[], threshold = 0.65): TwoAFCResult {
  if (trials.length === 0) return { accuracy: 0, n: 0, passes: false };
  const correct = trials.filter((t) => t.pickedReal).length;
  const accuracy = correct / trials.length; // 0.5 = chance = fooled
  return { accuracy, n: trials.length, passes: accuracy <= threshold };
}

// ——— combined report ———
export interface RealnessReportCard {
  antiGeneric: AntiGenericResult;
  fidelity?: FidelityResult;
  realness?: RealnessResult;
  aiTellRate?: number;
  /** the gate — release only when this passes. */
  twoAFC?: TwoAFCResult;
  /** diagnose-only (dep-injected judges), NOT gates: */
  spineContradictionRate?: number; // multi-turn deep-consistency
  pressureTellRate?: number; //姿态级 tell under probing
}

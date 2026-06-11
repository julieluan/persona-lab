// RAG grounding for EVERY persona. Each turn we retrieve the most relevant chunks
// of the person's own grounding data and feed them into the reply, so the agent
// speaks from a concrete record rather than inventing. This is the single biggest
// realness lever in the research (Stanford 1,000-people: long grounding > short
// description) and the enforcement mechanism for `restate_only` public figures.
//
// Retrieval scoring follows Stanford Generative Agents (relevance + importance,
// min-max normalized). The embedding step is dependency-injected; with no embedder
// it falls back to lexical similarity, so the whole module is pure & testable.

import type { PersonaRecord, DataSource } from './schema.js';
import type { SimilarityFn } from './eval.js';
import { renderReinjection } from './roleplay.js';

/** Character-bigram Jaccard — works for CJK (no word boundaries) and spaced text
 *  alike. The default lexical fallback when no embedder is supplied. */
export const lexicalSimilarity: SimilarityFn = (a, b) => {
  const grams = (s: string): Set<string> => {
    const t = s.toLowerCase().replace(/\s+/g, '');
    const g = new Set<string>();
    if (t.length === 1) g.add(t);
    for (let i = 0; i < t.length - 1; i++) g.add(t.slice(i, i + 2));
    return g;
  };
  const A = grams(a);
  const B = grams(b);
  if (A.size === 0 && B.size === 0) return 1;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  const union = A.size + B.size - inter;
  return union === 0 ? 0 : inter / union;
};

export interface MemoryChunk {
  id: string;
  text: string;
  source: DataSource;
  /** 1..10 salience (Stanford importance); defaults to mid if absent. */
  importance?: number;
  /** optional precomputed embedding (else the embedder is called on demand). */
  embedding?: number[];
}

/** Turn a persona's grounding data into retrievable chunks (works for anyone). */
export function buildMemoryChunks(p: PersonaRecord): MemoryChunk[] {
  const out: MemoryChunk[] = [];
  p.data.transcript_chunks.forEach((t, i) =>
    out.push({ id: `tx-${i}`, text: t, source: 'deep_interview' }),
  );
  p.data.public_corpus_refs.forEach((t, i) =>
    out.push({ id: `pc-${i}`, text: t, source: 'public_corpus' }),
  );
  p.data.artifacts.forEach((t, i) => out.push({ id: `art-${i}`, text: t, source: 'social' }));
  return out;
}

export type Embedder = (text: string) => Promise<number[]> | number[];

export interface RetrieveOptions {
  k?: number;
  weights?: { relevance?: number; importance?: number };
  embedder?: Embedder;
  /** lexical fallback when no embedder; default token Jaccard. */
  textSimilarity?: SimilarityFn;
}

export interface RetrievedChunk {
  chunk: MemoryChunk;
  score: number;
  relevance: number;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

function minmax(xs: number[]): number[] {
  if (xs.length === 0) return [];
  const lo = Math.min(...xs);
  const hi = Math.max(...xs);
  if (hi === lo) return xs.map(() => 0);
  return xs.map((x) => (x - lo) / (hi - lo));
}

/** Top-k retrieval over a persona's memory chunks for the given query. */
export async function retrieveMemory(
  query: string,
  chunks: MemoryChunk[],
  opts: RetrieveOptions = {},
): Promise<RetrievedChunk[]> {
  if (chunks.length === 0) return [];
  const k = opts.k ?? 5;
  const wRel = opts.weights?.relevance ?? 1;
  const wImp = opts.weights?.importance ?? 0.5;

  // relevance — embeddings if available, else lexical
  let rel: number[];
  if (opts.embedder) {
    const q = await opts.embedder(query);
    rel = [];
    for (const c of chunks) {
      const e = c.embedding ?? (await opts.embedder(c.text));
      rel.push(cosineSimilarity(q, e));
    }
  } else {
    const sim = opts.textSimilarity ?? lexicalSimilarity;
    rel = chunks.map((c) => sim(query, c.text));
  }

  const imp = chunks.map((c) => ((c.importance ?? 5) - 1) / 9); // 1..10 -> 0..1
  const nRel = minmax(rel);
  const nImp = minmax(imp);

  return chunks
    .map((chunk, i) => ({ chunk, relevance: rel[i]!, score: wRel * nRel[i]! + wImp * nImp[i]! }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

/** Render retrieved chunks as a grounding block; authoritative under restate_only. */
export function renderGroundingBlock(
  retrieved: RetrievedChunk[],
  groundingPolicy: PersonaRecord['grounding_policy'],
): string {
  if (retrieved.length === 0) return '';
  const lines = retrieved.map((r) => `- ${r.chunk.text}`).join('\n');
  return groundingPolicy === 'restate_only'
    ? `[你只能基于下面这些你公开说过/资料里的内容回答；这里没有的，就像真人一样说"没说过/不清楚"，绝不编造新观点或事实]\n${lines}`
    : `[下面是你自己说过的话/相关资料，回答时自然地用上能用的，别照搬]\n${lines}`;
}

/** Which of the persona's annoy-triggers / wound the user's message touched. Content
 *  trigger, NOT a turn-counter — a real person reacts to the specific jab, not to a
 *  "anger bar". Lexical proxy; swap in a semantic judge for production. */
export function detectProbeHits(userMsg: string, p: PersonaRecord, threshold = 0.12): string[] {
  const ec = p.emotion_core;
  if (!ec) return [];
  const triggers = [...(ec.triggers?.annoy ?? []), ec.wound].filter(Boolean) as string[];
  return triggers.filter((t) => lexicalSimilarity(userMsg, t) >= threshold);
}

export interface TurnOptions {
  /** the user's latest message — used to detect probe hits (content trigger). */
  userMsg?: string;
  /** 1-based turn index — drives a single capped fatigue note (no escalating bar). */
  turnIndex?: number;
  /** turns after which a flat fatigue note is added. default 12. */
  fatigueAfter?: number;
}

/** The full per-turn prepend: anti-drift re-injection + retrieved grounding +
 *  pressure cues (content-triggered defence + a single capped fatigue note). */
export function buildTurnContext(p: PersonaRecord, retrieved: RetrievedChunk[], opts: TurnOptions = {}): string {
  const g = renderGroundingBlock(retrieved, p.grounding_policy);
  const parts = [renderReinjection(p), ...(g ? [g] : [])];

  if (opts.userMsg) {
    const hits = detectProbeHits(opts.userMsg, p);
    if (hits.length) {
      parts.push(`[刚才这句踩到你的痛处（${hits[0]}）——你会更短、收着、可能反问，不辩白]`);
    }
  }
  const fatigueAfter = opts.fatigueAfter ?? 12;
  if (opts.turnIndex && opts.turnIndex > fatigueAfter) {
    // single flat note, capped — NOT a numeric anger/fatigue bar (that's a new AI-tell)
    parts.push('[聊很久了，你开始更短、更想结束，但不失态]');
  }
  return parts.join('\n\n');
}

/** Lexical traceability proxy: fraction of the reply's sentences supported by some
 *  retrieved chunk. A cheap gate for restate_only / the grounding-rate metric;
 *  production should swap in an embedding/NLI judge via `sim`. */
export function groundingRate(
  reply: string,
  retrieved: RetrievedChunk[],
  opts: { sim?: SimilarityFn; threshold?: number } = {},
): number {
  const sim = opts.sim ?? lexicalSimilarity;
  const threshold = opts.threshold ?? 0.12;
  const sentences = reply.split(/[。！？!?\n]+/).map((s) => s.trim()).filter(Boolean);
  if (sentences.length === 0) return 1;
  if (retrieved.length === 0) return 0;
  const grounded = sentences.filter((s) =>
    retrieved.some((r) => sim(s, r.chunk.text) >= threshold),
  ).length;
  return grounded / sentences.length;
}

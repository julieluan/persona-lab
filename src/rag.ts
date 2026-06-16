// RAG grounding for EVERY persona. Each turn we retrieve the most relevant chunks
// of the person's own grounding data and feed them into the reply, so the agent
// speaks from a concrete record rather than inventing. This is the single biggest
// realness lever in the research (Stanford 1,000-people: long grounding > short
// description) and the enforcement mechanism for `restate_only` public figures.
//
// Retrieval scoring follows Stanford Generative Agents (relevance + importance,
// min-max normalized). The embedding step is dependency-injected; with no embedder
// it falls back to lexical similarity, so the whole module is pure & testable.
//
// v2.4 (借鉴 interview-trust-layer, 安子岩复刻实测): 语义RAG判断层选择性注入 = 5.87,
// 裸模型 = 5.67, 全量倾倒/弱检索 = 5.5~5.11, 词面检索 5.11 是唯一低于不做的档。
// 两个结论进了这里: ① chunks 分两层 — judgment(话题→本人判断, 验真真正吃的层,
// 注入时优先) / knowledge(事实); ② 检索加 RAW 相关度阈值地板 — 低于地板宁可一条
// 不注入, 也不让 minmax 把垃圾分拉满后硬塞 top-k(那就是 5.11 档的成因)。

import type { PersonaRecord, DataSource } from './schema.js';
import type { SimilarityFn } from './eval.js';
import { renderReinjection } from './roleplay.js';
import { detectRepetitionTells } from './aiTellLinter.js';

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

/** judgment = 话题→本人判断(stance/belief/spine/reflections — 验真真正吃的层);
 *  knowledge = 事实(语料/资料)。judgment 在注入时排前。 */
export type ChunkLayer = 'judgment' | 'knowledge';

export interface MemoryChunk {
  id: string;
  text: string;
  source: DataSource;
  /** judgment | knowledge; absent = knowledge (兼容旧 chunk). */
  layer?: ChunkLayer;
  /** 1..10 salience (Stanford importance); defaults to mid if absent. */
  importance?: number;
  /** optional precomputed embedding (else the embedder is called on demand). */
  embedding?: number[];
}

/** Turn a persona's grounding data into retrievable chunks (works for anyone).
 *  Knowledge layer from data.*; judgment layer from stance / belief / causal_spine /
 *  reflections / why_chains — "这个人会怎么判断" 必须可被检索命中, 不能只躺在
 *  system prompt 顶部的低权重区。 */
export function buildMemoryChunks(p: PersonaRecord): MemoryChunk[] {
  const out: MemoryChunk[] = [];
  // —— knowledge ——
  p.data.transcript_chunks.forEach((t, i) =>
    out.push({ id: `tx-${i}`, text: t, source: 'deep_interview', layer: 'knowledge' }),
  );
  p.data.public_corpus_refs.forEach((t, i) =>
    out.push({ id: `pc-${i}`, text: t, source: 'public_corpus', layer: 'knowledge' }),
  );
  p.data.artifacts.forEach((t, i) =>
    out.push({ id: `art-${i}`, text: t, source: 'social', layer: 'knowledge' }),
  );
  // —— judgment (importance 偏高: 判断比事实更该被想起) ——
  p.stance.forEach((s, i) =>
    out.push({
      id: `st-${i}`,
      text: `对「${s.topic}」: ${s.position} — ${s.reasons.join('；')}`,
      source: 'deep_interview',
      layer: 'judgment',
      importance: 7,
    }),
  );
  (p.belief?.core_beliefs ?? []).forEach((b, i) =>
    out.push({ id: `bf-${i}`, text: b, source: 'deep_interview', layer: 'judgment', importance: 7 }),
  );
  (p.causal_spine ?? []).forEach((c, i) =>
    out.push({
      id: `sp-${i}`,
      text: `${c.root} → ${c.generates.join('；')}`,
      source: 'deep_interview',
      layer: 'judgment',
      importance: 8,
    }),
  );
  p.reflections.forEach((r, i) =>
    out.push({ id: `rf-${i}`, text: r.insight, source: 'deep_interview', layer: 'judgment', importance: 6 }),
  );
  p.why_chains.forEach((w, i) =>
    out.push({
      id: `wc-${i}`,
      text: `决定: ${w.decision} ←因为 ${w.root}`,
      source: 'deep_interview',
      layer: 'judgment',
      importance: 7,
    }),
  );
  return out;
}

export type Embedder = (text: string) => Promise<number[]> | number[];

/** Bulk embedder seam (e.g. @dreamer/shared embedBatch partial-applied). */
export type BatchEmbedder = (texts: string[]) => Promise<number[][]>;

/** Embed every chunk ONCE up front (大语料必做 — per-query re-embedding of a
 *  几十万字 corpus is unaffordable). Returns new chunks with `embedding` set;
 *  chunks that already carry one are kept as-is. */
export async function precomputeChunkEmbeddings(
  chunks: MemoryChunk[],
  embed: BatchEmbedder,
): Promise<MemoryChunk[]> {
  const todo = chunks.filter((c) => !c.embedding);
  if (todo.length === 0) return chunks;
  const vecs = await embed(todo.map((c) => c.text));
  const byId = new Map(todo.map((c, i) => [c.id, vecs[i]!]));
  return chunks.map((c) => (c.embedding ? c : { ...c, embedding: byId.get(c.id) }));
}

export interface RetrieveOptions {
  k?: number;
  weights?: { relevance?: number; importance?: number };
  embedder?: Embedder;
  /** lexical fallback when no embedder; default token Jaccard. */
  textSimilarity?: SimilarityFn;
  /** RAW relevance floor — chunks below it are dropped BEFORE minmax, and if
   *  nothing clears it we inject NOTHING (弱检索注入噪音 = 实测 5.11 档, 比不
   *  注入还差)。default: 0.45 with an embedder (cosine); 0.02 lexical — char-bigram
   *  Jaccard 被 query/chunk 长度差稀释(相关对≈0.05~0.15, 无关对≈0.000), 词面地板
   *  只负责拒纯零噪音, 质量主力在 embedding 档。 */
  threshold?: number;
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

  // threshold floor on RAW relevance — BEFORE minmax(minmax 会把垃圾分拉满)。
  // 全军覆没就一条不注入: better nothing than noise(实测 5.11 档教训)。
  const floor = opts.threshold ?? (opts.embedder ? 0.45 : 0.02);
  const alive = chunks.map((c, i) => ({ c, i })).filter(({ i }) => rel[i]! >= floor);
  if (alive.length === 0) return [];

  const imp = alive.map(({ c }) => ((c.importance ?? 5) - 1) / 9); // 1..10 -> 0..1
  const nRel = minmax(alive.map(({ i }) => rel[i]!));
  const nImp = minmax(imp);

  const ranked = alive
    .map(({ c, i }, j) => ({ chunk: c, relevance: rel[i]!, score: wRel * nRel[j]! + wImp * nImp[j]! }))
    .sort((a, b) => b.score - a.score);

  // judgment 保位注入: 排名不抢(相关度第一的照样第一), 但只要有判断层命中,
  // top-k 里必须有它 — "ta会怎么判断" 是验真真正吃的层, 不能被事实块挤光。
  const top = ranked.slice(0, k);
  if (!top.some((r) => r.chunk.layer === 'judgment')) {
    const bestJudgment = ranked.find((r) => r.chunk.layer === 'judgment');
    if (bestJudgment) top[Math.max(0, top.length - 1)] = bestJudgment;
  }
  return top;
}

/** Render retrieved chunks as a grounding block; authoritative under restate_only.
 *  v2.4.5 (真人A day2 实弹): 检索语料是"素材"不是"台词"。本人当场识破分身把旧句
 *  ("一干到退休太吓人")从 996 语境整句平移到泛规划题——「不要硬搬我之前的话，
 *  语境不同，问题也不同」。所以接地块明确禁止整句搬运，只准当原料按当前问题重述。 */
export function renderGroundingBlock(
  retrieved: RetrievedChunk[],
  groundingPolicy: PersonaRecord['grounding_policy'],
): string {
  if (retrieved.length === 0) return '';
  const lines = retrieved.map((r) => `- ${r.chunk.text}`).join('\n');
  const antiTransplant =
    '这些是你的「素材」不是「台词」：用它们透出你的立场和口吻，但必须针对当前这个问题重新组织你的话。' +
    '绝不把某句旧话整句搬过来——那句话当时是回答别的问题/在别的语境下说的，硬搬到这儿语境对不上，真人一眼就识破。';
  return groundingPolicy === 'restate_only'
    ? `[你只能基于下面这些你公开说过/资料里的内容回答；这里没有的，就像真人一样说"没说过/不清楚"，绝不编造新观点或事实。${antiTransplant}]\n${lines}`
    : `[下面是你自己说过的话/相关资料。${antiTransplant}]\n${lines}`;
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
  /** prior twin replies this conversation — drives the DYNAMIC anti-echo: if an
   *  opening phrase is over-used, this turn is told to drop it. The static
   *  prohibition in roleplay.ts isn't enough under strong dialog-history echo
   *  (合成人甲「没必要」连用 4+ 轮),so we name-and-ban the offending opener per turn. */
  priorReplies?: string[];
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
  // dynamic anti-echo: name the over-used opener and ban it THIS turn. Stronger
  // than the static rule because it cites the exact word the model is looping on.
  if (opts.priorReplies && opts.priorReplies.length >= 2) {
    const rep = detectRepetitionTells(opts.priorReplies, { minRepeat: 2, share: 0.5 });
    if (rep.opener) {
      parts.push(`[你已经连着用「${rep.opener}」开头好几条了——这条务必换个开头，别再以「${rep.opener}」起句，真人说话会变花样]`);
    }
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

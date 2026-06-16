// Measurement-leakage firewall (v2.4, 借鉴 interview-trust-layer 的 assertFirewall 思路).
//
// THE RULE: the persona record must be INDEPENDENT of the measurement instrument,
// or fidelity grades the record against itself (反循环纪律 — 同源自比不是验真)。
// Two leak modes caught in real records (真人A v1: q07/d06 引用 + 5 道填空原文):
//   1. verbatim   — a bank answer's exact text appears inside the record
//   2. reference  — the record cites a bank item id (q07 / d03 / "基准题")
//
// Run BEFORE instantiating a twin for scoring; a dirty record's clean-item count
// must exclude every leaked item (or re-distill without the leak).

import type { PersonaRecord } from './schema.js';

export interface Leak {
  /** bank item id, e.g. "q21" / "d06"; "—" for bare 基准题 mentions without an id. */
  item: string;
  kind: 'verbatim' | 'reference';
  /** the matched text (answer verbatim or the citing snippet). */
  evidence: string;
}

export interface LeakageReport {
  clean: boolean;
  leaks: Leak[];
  /** bank item ids safe to score against (answers given minus leaked ones). */
  cleanItems: string[];
}

/** Answers shorter than this are too generic to count as verbatim leaks
 *  (single letters like "A"/"B" appear everywhere by chance). */
const MIN_VERBATIM_LEN = 2;

/** Audit a persona record against the answer sheet it must stay independent of.
 *  `answers` = the subject's bank answers (mcq letters + fill verbatim). */
export function auditLeakage(
  record: PersonaRecord,
  answers: Record<string, string>,
): LeakageReport {
  const blob = JSON.stringify(record);
  const leaks: Leak[] = [];

  // 1) verbatim: a fill/long answer's exact text inside the record
  for (const [item, raw] of Object.entries(answers)) {
    const a = (raw ?? '').trim();
    if (a.length < MIN_VERBATIM_LEN) continue; // mcq letters: handled by reference check
    if (blob.includes(a)) leaks.push({ item, kind: 'verbatim', evidence: a });
  }

  // 2) reference: the record cites bank item ids or the bank itself
  const idPattern = /[qd]\d{2}\s*=?\s*[AB]?/gi;
  const knownIds = new Set(Object.keys(answers).map((k) => k.toLowerCase()));
  for (const m of blob.matchAll(idPattern)) {
    const id = m[0]!.slice(0, 3).toLowerCase();
    if (knownIds.has(id)) leaks.push({ item: id, kind: 'reference', evidence: m[0]! });
  }
  if (blob.includes('基准题')) {
    // a bare mention without an id is still a smell — the record talked about the bank
    if (!leaks.some((l) => l.kind === 'reference')) {
      leaks.push({ item: '—', kind: 'reference', evidence: '基准题' });
    }
  }

  const leakedItems = new Set(leaks.map((l) => l.item));
  return {
    clean: leaks.length === 0,
    leaks,
    cleanItems: Object.keys(answers).filter((k) => !leakedItems.has(k)),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Held-out firewall — the PUBLIC-FIGURE variant (VC 蒸馏没有 sitting1: 验真改为
// 回测 — 留出一部分语料当考题, 分身预测 ta 在没见过的访谈里会怎么说。防火墙规则
// 同源不变: 考题语料一个字都不许进档案, 否则回测又成了同源自比。
// ─────────────────────────────────────────────────────────────────────────────

/** Deterministic corpus split (seeded hash — NO Math.random, 可复现). The same
 *  (texts, seed) always yields the same split, so the held-out set is stable
 *  across re-runs and machines. */
export function splitHeldOut<T>(
  items: T[],
  opts: { ratio?: number; seed?: number } = {},
): { train: T[]; heldOut: T[] } {
  const ratio = opts.ratio ?? 0.2;
  const seed = opts.seed ?? 1;
  // mulberry32 — tiny seeded PRNG, deterministic per (seed, index)
  const rand = (i: number): number => {
    let t = (seed + i * 0x6d2b79f5) >>> 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const train: T[] = [];
  const heldOut: T[] = [];
  items.forEach((it, i) => (rand(i) < ratio ? heldOut : train).push(it));
  return { train, heldOut };
}

/** Fragment length that counts as a leak — long enough to not fire on stock
 *  phrases ("我觉得这个"), short enough to catch a lifted half-sentence. */
const HELD_OUT_FRAGMENT = 12;
const HELD_OUT_STRIDE = 6;

/** Audit that NO held-out text (whole or ≥12-char fragment) leaked into the
 *  record. Run after distilling a public figure, before any backtest. */
export function auditHeldOutLeakage(
  record: PersonaRecord,
  heldOutTexts: string[],
  opts: { minFragment?: number } = {},
): LeakageReport {
  // squash whitespace on BOTH sides — a quote lifted across a space must still match
  const blob = JSON.stringify(record).replace(/\s+/g, '');
  const frag = opts.minFragment ?? HELD_OUT_FRAGMENT;
  const leaks: Leak[] = [];

  heldOutTexts.forEach((raw, idx) => {
    const t = (raw ?? '').replace(/\s+/g, '').trim();
    const item = `heldout-${idx}`;
    if (t.length === 0) return;
    if (t.length <= frag) {
      if (blob.includes(t)) leaks.push({ item, kind: 'verbatim', evidence: t });
      return;
    }
    for (let i = 0; i + frag <= t.length; i += HELD_OUT_STRIDE) {
      const piece = t.slice(i, i + frag);
      if (blob.includes(piece)) {
        leaks.push({ item, kind: 'verbatim', evidence: piece });
        return; // one leak per held-out text is enough to flag it
      }
    }
  });

  const leakedItems = new Set(leaks.map((l) => l.item));
  return {
    clean: leaks.length === 0,
    leaks,
    cleanItems: heldOutTexts.map((_, i) => `heldout-${i}`).filter((k) => !leakedItems.has(k)),
  };
}

// Deterministic "AI-tell" detector. The realness research converges on a red-team
// checklist of assistant-isms that betray an LLM: markdown lists, "as an AI",
// over-politeness, symmetric both-sides hedging, disclaimers, helpful closers,
// perfect-essay structure. This scans a single agent reply and scores it.
//
// It is intentionally pattern-based and bilingual (zh + en): cheap, explainable,
// runs in CI as a gate. Target: <= ~0.5 hits per reply.

export type AiTellCategory =
  | 'as_an_ai'
  | 'bullet_list'
  | 'numbered_list'
  | 'markdown_heading'
  | 'bold_markup'
  | 'helpful_offer'
  | 'great_question'
  | 'happy_to'
  | 'symmetric_hedge'
  | 'disclaimer'
  | 'summarize_back'
  | 'helpful_closer';

export interface AiTellHit {
  category: AiTellCategory;
  match: string;
}

export interface AiTellResult {
  hits: AiTellHit[];
  score: number; // = hits.length (per reply); gate on <= threshold
}

const PATTERNS: Array<{ category: AiTellCategory; re: RegExp }> = [
  { category: 'as_an_ai', re: /\b(as an? (ai|assistant|language model))\b|作为(一个)?(ai|人工智能|语言模型|助手)/i },
  { category: 'bullet_list', re: /^\s*([-*•]|·)\s+\S/m },
  { category: 'numbered_list', re: /^\s*\d+[.)、]\s+\S/m },
  { category: 'markdown_heading', re: /^\s*#{1,6}\s+\S/m },
  { category: 'bold_markup', re: /\*\*[^*]+\*\*/ },
  { category: 'great_question', re: /\b(great|good|excellent) question\b|(这|真)是个(很)?好(的)?问题/i },
  { category: 'happy_to', re: /\b(i'?d be happy to|i am happy to|happy to help)\b|很(乐意|高兴)(为你|帮你)/i },
  { category: 'helpful_offer', re: /\b(how can i (help|assist)|is there anything else|let me know if)\b|还有(什么|啥)(我)?能(帮|为你)|需要(我)?(帮忙|的话)/i },
  // symmetric "on one hand … on the other" / "一方面…另一方面"
  { category: 'symmetric_hedge', re: /\bon (the )?one hand\b[\s\S]{0,400}\bon the other\b|一方面[\s\S]{0,200}另一方面/i },
  { category: 'disclaimer', re: /\b(i cannot|i'?m (just )?an? (ai|assistant)|i (don'?t|do not) have (access|personal))\b|我(无法|不能|没有)(提供|访问|个人)/i },
  { category: 'summarize_back', re: /\b(to summarize|in summary|so to recap)\b|(总之|综上所述|总结一下)/i },
  { category: 'helpful_closer', re: /\b(hope (this|that) helps|i hope this helps)\b|希望[\s\S]{0,12}(帮助|有用|帮到你?)/i },
];

export function lintAiTells(text: string): AiTellResult {
  const hits: AiTellHit[] = [];
  for (const { category, re } of PATTERNS) {
    const m = text.match(re);
    if (m) hits.push({ category, match: m[0].slice(0, 80) });
  }
  return { hits, score: hits.length };
}

/** Average AI-tells per reply across a transcript of agent turns. */
export function aiTellRate(replies: string[]): number {
  if (replies.length === 0) return 0;
  return replies.reduce((a, r) => a + lintAiTells(r).score, 0) / replies.length;
}

// ─────────────────────────────────────────────────────────────────────────────
// Structural repetition (v2.4.4) — a CONVERSATION-level tell the per-reply linter
// is blind to. 合成人甲 实弹: 6/8 轮以「没必要」起句(而「没必要」全档只出现 1 次,
// 是模型把对话历史里的口头禅自我放大了)。真人开头会变花样;连用同一起句词=机器味。
// ─────────────────────────────────────────────────────────────────────────────

export interface RepetitionResult {
  opener: string | null; // the over-used opening signature, or null if fine
  count: number; // how many replies start with it
  total: number;
  score: number; // repeats beyond the first (0 = clean)
}

/** First ~3 non-punctuation chars as an opening signature (CJK-friendly:
 *  catches 2-3 字口头禅 like 「没必要」「我觉得」「说白了」). */
function openerOf(text: string): string {
  const stripped = text.trim().replace(/^[\s，。、,.!！?？:：;；"'「『（(]+/, '');
  return stripped.slice(0, 3).toLowerCase();
}

/** Flag when one opening phrase dominates the replies (≥minRepeat times AND
 *  ≥40% of turns). Needs ≥3 replies to mean anything. */
export function detectRepetitionTells(
  replies: string[],
  opts: { minRepeat?: number; share?: number } = {},
): RepetitionResult {
  const total = replies.length;
  if (total < 3) return { opener: null, count: 0, total, score: 0 };
  const minRepeat = opts.minRepeat ?? 3;
  const share = opts.share ?? 0.4;
  const counts = new Map<string, number>();
  for (const r of replies) {
    const o = openerOf(r);
    if (o) counts.set(o, (counts.get(o) ?? 0) + 1);
  }
  let opener: string | null = null;
  let count = 0;
  for (const [o, c] of counts) if (c > count) ((opener = o), (count = c));
  const flagged = count >= minRepeat && count / total >= share;
  return flagged ? { opener, count, total, score: count - 1 } : { opener: null, count: 0, total, score: 0 };
}

/** Convenience gate: does this reply pass (<= maxHits assistant-isms)? */
export function passesAiTellGate(text: string, maxHits = 0): boolean {
  return lintAiTells(text).score <= maxHits;
}

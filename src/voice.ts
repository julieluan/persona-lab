// Voice-fidelity proxy (v2.4.6). The #1 recurring real-twin failure is
// 「想法像但口语不像」——content/stance matches, the IDIOLECT doesn't (真人A day2,
// 真人B 场1). The AI-tell linter catches machine-isms; it does NOT catch "this isn't
// THIS person's mouth". This module measures STYLE, orthogonal to content:
//   - lexical signature: how much of the reply's texture is drawn from the person's
//     own known patterns (char-bigram coverage against their voice corpus)
//   - length fit: does the reply's length sit inside the person's typical lengths
//   - quirk hits: did the person's catchphrases/口头禅 actually show up
//
// HONEST SCOPE: this is a proxy. The real judge of voice is the person (本人评).
// But it turns the headline failure into a measurable number you can track per turn.

import type { VoiceSample } from './schema.js';

/** char bigrams (CJK-friendly: no word boundaries). 单字也算一个 gram. */
function bigrams(s: string): Set<string> {
  const t = s.toLowerCase().replace(/\s+/g, '');
  const g = new Set<string>();
  if (t.length === 1) g.add(t);
  for (let i = 0; i < t.length - 1; i++) g.add(t.slice(i, i + 2));
  return g;
}

function lenClass(chars: number): 'quip' | 'short' | 'long' {
  if (chars <= 8) return 'quip';
  if (chars <= 40) return 'short';
  return 'long';
}

export interface VoiceFidelity {
  score: number; // 0..1 blended
  lexical: number; // fraction of reply texture drawn from the person's voice corpus
  lengthFit: number; // 1 if reply's length-class is in the person's repertoire, else partial
  quirkHits: string[]; // which quirks/catchphrases appeared verbatim
}

/** How much does `reply` sound like this person — by style, not content. */
export function voiceFidelity(
  reply: string,
  samples: VoiceSample[],
  quirks: string[] = [],
): VoiceFidelity {
  const r = reply.trim();
  if (!r || samples.length === 0) return { score: 0, lexical: 0, lengthFit: 0, quirkHits: [] };

  // lexical signature: reply bigrams covered by the union of the person's voice-sample bigrams
  const corpus = new Set<string>();
  for (const s of samples) for (const g of bigrams(s.text)) corpus.add(g);
  const rg = [...bigrams(r)];
  const covered = rg.filter((g) => corpus.has(g)).length;
  const lexical = rg.length ? covered / rg.length : 0;

  // length fit: the person's length-class repertoire from their samples
  const repertoire = new Set(samples.map((s) => s.length_class));
  const rc = lenClass(r.replace(/\s+/g, '').length);
  // exact class in repertoire = 1; adjacent class = 0.5; else 0
  const order = ['quip', 'short', 'long'];
  const lengthFit = repertoire.has(rc)
    ? 1
    : [...repertoire].some((c) => Math.abs(order.indexOf(c) - order.indexOf(rc)) === 1)
      ? 0.5
      : 0;

  const quirkHits = quirks.filter((q) => q && r.includes(q));

  // blend: lexical is the main signal; length fit is a guardrail; quirks are a bonus.
  const quirkBonus = Math.min(0.1, quirkHits.length * 0.05);
  const score = Math.min(1, 0.7 * lexical + 0.25 * lengthFit + quirkBonus);
  return { score: Number(score.toFixed(3)), lexical: Number(lexical.toFixed(3)), lengthFit, quirkHits };
}

/** Cross-persona voice distance (for synthetic-crowd diversity): 1 - bigram Jaccard
 *  between two voice corpora. High = distinct voices; low = collapsing to one mouth. */
export function voiceDistance(a: VoiceSample[], b: VoiceSample[]): number {
  const ga = new Set<string>();
  const gb = new Set<string>();
  for (const s of a) for (const g of bigrams(s.text)) ga.add(g);
  for (const s of b) for (const g of bigrams(s.text)) gb.add(g);
  if (ga.size === 0 && gb.size === 0) return 0;
  let inter = 0;
  for (const g of ga) if (gb.has(g)) inter++;
  const union = ga.size + gb.size - inter;
  return union === 0 ? 0 : 1 - inter / union;
}

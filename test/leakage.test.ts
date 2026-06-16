import { describe, it, expect } from 'vitest';
import { auditLeakage } from '../src/leakage.js';
import { PersonaRecord } from '../src/schema.js';
import { samplePersona } from './fixture.js';

// v2.4 — measurement-leakage firewall (借鉴 interview-trust-layer assertFirewall 思路).
// 真实事故还原: 真人A v1 档案里 "基准题 d06=A" 的引用 + 5 道填空原文, 把 fidelity
// 变成了同源自比 — 这些用例在修复前应 RED。

const answers = {
  q01: 'A',
  d06: 'A',
  q21: '恭喜啊',
  q22: '一般不会打',
};

describe('v2.4: auditLeakage', () => {
  it('passes a clean record', () => {
    const r = auditLeakage(samplePersona, { q21: '这句话绝不在面馆老板档案里出现' });
    expect(r.clean).toBe(true);
    expect(r.cleanItems).toEqual(['q21']);
  });

  it('catches a verbatim fill-answer leak (真人A q21 模式)', () => {
    const dirty = PersonaRecord.parse({
      ...samplePersona,
      behavioralAnchors: [...samplePersona.behavioralAnchors, '朋友升职会回「恭喜啊」'],
    });
    const r = auditLeakage(dirty, answers);
    expect(r.clean).toBe(false);
    expect(r.leaks.some((l) => l.item === 'q21' && l.kind === 'verbatim')).toBe(true);
    expect(r.cleanItems).not.toContain('q21');
  });

  it('catches a bank-item reference leak (真人A d06=A 模式)', () => {
    const dirty = PersonaRecord.parse({
      ...samplePersona,
      behavioralAnchors: [...samplePersona.behavioralAnchors, '大事自己扛谁也不说（基准题 d06=A）'],
    });
    const r = auditLeakage(dirty, answers);
    expect(r.clean).toBe(false);
    expect(r.leaks.some((l) => l.item === 'd06' && l.kind === 'reference')).toBe(true);
  });

  it('does not false-positive on bare mcq letters', () => {
    // "A"/"B" 出现在任何档案里都是巧合, 不算 verbatim 泄漏
    const r = auditLeakage(samplePersona, { q01: 'A', d01: 'B' });
    expect(r.leaks.filter((l) => l.kind === 'verbatim')).toEqual([]);
  });
});

// VC-pilot step 2 — held-out 回测防火墙(公众人物没有 sitting1, 验真=回测,
// 考题语料一个字不许进档案)。
import { splitHeldOut, auditHeldOutLeakage } from '../src/leakage.js';

describe('VC pilot: splitHeldOut + auditHeldOutLeakage', () => {
  it('split is deterministic for the same seed and disjoint/complete', () => {
    const items = Array.from({ length: 100 }, (_, i) => `q-${i}`);
    const a = splitHeldOut(items, { ratio: 0.2, seed: 7 });
    const b = splitHeldOut(items, { ratio: 0.2, seed: 7 });
    expect(a.heldOut).toEqual(b.heldOut);
    expect(a.train.length + a.heldOut.length).toBe(100);
    expect(a.heldOut.length).toBeGreaterThan(5); // ~20 expected
    expect(a.heldOut.length).toBeLessThan(40);
    // different seed → different split
    const c = splitHeldOut(items, { ratio: 0.2, seed: 8 });
    expect(c.heldOut).not.toEqual(a.heldOut);
  });

  it('passes when the record never saw the held-out texts', () => {
    const r = auditHeldOutLeakage(samplePersona, ['这位投资人在某播客里聊了消费赛道的退潮逻辑']);
    expect(r.clean).toBe(true);
  });

  it('catches a lifted fragment of a held-out quote inside the record', () => {
    const heldOut = ['SaaS 创业要先解决 distribution 再谈产品体验这个老问题'];
    const dirty = PersonaRecord.parse({
      ...samplePersona,
      data: {
        ...samplePersona.data,
        // 蒸馏者手滑把考题访谈里的半句话写进了档案
        transcript_chunks: [...samplePersona.data.transcript_chunks, '他常说要先解决 distribution 再谈产品'],
      },
    });
    const r = auditHeldOutLeakage(dirty, heldOut);
    expect(r.clean).toBe(false);
    expect(r.leaks[0]!.kind).toBe('verbatim');
  });
});

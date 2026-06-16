import { describe, it, expect } from 'vitest';
import {
  buildMemoryChunks,
  retrieveMemory,
  renderGroundingBlock,
  buildTurnContext,
  groundingRate,
  detectProbeHits,
  cosineSimilarity,
  lexicalSimilarity,
  type MemoryChunk,
} from '../src/rag.js';
import { PersonaRecord } from '../src/schema.js';
import { samplePersona } from './fixture.js';

describe('rag — memory chunks', () => {
  it('builds knowledge chunks from every grounding bucket with correct source tags', () => {
    const chunks = buildMemoryChunks(samplePersona);
    const knowledge = chunks.filter((c) => c.layer === 'knowledge');
    expect(knowledge.length).toBe(samplePersona.data.transcript_chunks.length);
    expect(chunks.every((c) => c.source === 'deep_interview')).toBe(true);

    const vc = PersonaRecord.parse({
      ...samplePersona,
      provenance: 'public_figure_grounded',
      grounding_policy: 'restate_only',
      data: { transcript_chunks: [], public_corpus_refs: ['我一直说 SaaS 要先有 distribution'], artifacts: [] },
    });
    const vcChunks = buildMemoryChunks(vc);
    expect(vcChunks[0]!.source).toBe('public_corpus');
  });

  // v2.4 — judgment layer (借鉴 interview-trust-layer 实测: 判断层才是验真真正吃的层)
  it('builds judgment chunks from stance/belief/spine/reflections/why_chains', () => {
    const chunks = buildMemoryChunks(samplePersona);
    const judgment = chunks.filter((c) => c.layer === 'judgment');
    expect(judgment.length).toBeGreaterThan(0);
    expect(judgment.some((c) => c.text.includes('某记账App'))).toBe(true); // stance → judgment
    // judgment chunks默认 importance 高于 knowledge 的默认中位
    expect(judgment.every((c) => (c.importance ?? 5) >= 6)).toBe(true);
  });
});

describe('rag — retrieval (lexical fallback, CJK-aware)', () => {
  it('ranks the on-topic chunk first', async () => {
    const chunks = buildMemoryChunks(samplePersona); // 注册… / 那次帮我省了…
    const top = await retrieveMemory('注册流程会不会太麻烦', chunks, { k: 2 });
    expect(top[0]!.chunk.text).toContain('注册');
  });

  it('respects k on an on-topic query and returns [] for empty memory', async () => {
    const chunks = buildMemoryChunks(samplePersona);
    expect((await retrieveMemory('注册流程', chunks, { k: 1 })).length).toBe(1);
    expect(await retrieveMemory('x', [], {})).toEqual([]);
  });

  // v2.4 — threshold floor: 弱检索宁可不注入(实测 5.11 档 = 唯一比不做还差的)
  it('injects NOTHING when no chunk clears the relevance floor', async () => {
    const chunks = buildMemoryChunks(samplePersona);
    expect(await retrieveMemory('量子色动力学微扰展开', chunks, { k: 3 })).toEqual([]);
  });

  it('keeps at least one judgment chunk in top-k when one cleared the floor', async () => {
    const chunks = buildMemoryChunks(samplePersona);
    const top = await retrieveMemory('记账App到底好不好用', chunks, { k: 2 });
    expect(top.some((r) => r.chunk.layer === 'judgment')).toBe(true);
  });

  it('uses embeddings when an embedder is provided', async () => {
    const chunks: MemoryChunk[] = [
      { id: 'a', text: 'apples', source: 'social', embedding: [1, 0] },
      { id: 'b', text: 'oranges', source: 'social', embedding: [0, 1] },
    ];
    const embedder = (t: string) => (t === 'fruit query' ? [1, 0.1] : [0, 0]);
    const top = await retrieveMemory('fruit query', chunks, { embedder, k: 1 });
    expect(top[0]!.chunk.id).toBe('a');
  });

  it('cosineSimilarity is 1 for parallel, 0 for orthogonal', () => {
    expect(cosineSimilarity([1, 1], [2, 2])).toBeCloseTo(1, 6);
    expect(cosineSimilarity([1, 0], [0, 1])).toBe(0);
  });
});

describe('rag — grounding block & per-turn context', () => {
  it('restate_only renders an authoritative, no-fabrication block', async () => {
    const chunks = buildMemoryChunks(samplePersona);
    const top = await retrieveMemory('注册', chunks, { k: 2 });
    const block = renderGroundingBlock(top, 'restate_only');
    expect(block).toMatch(/只能基于/);
    expect(block).toMatch(/绝不编造/);
    expect(renderGroundingBlock([], 'open')).toBe('');
  });

  // v2.4.5 — 真人A day2:禁止把检索语料整句跨语境硬搬(本人当场识破)
  it('grounding block forbids verbatim cross-context transplant', async () => {
    const chunks = buildMemoryChunks(samplePersona);
    const top = await retrieveMemory('注册', chunks, { k: 2 });
    expect(renderGroundingBlock(top, 'open')).toMatch(/素材.*不是.*台词|整句搬/);
    expect(renderGroundingBlock(top, 'restate_only')).toMatch(/整句搬/);
  });

  it('buildTurnContext combines anti-drift re-injection + grounding', async () => {
    const chunks = buildMemoryChunks(samplePersona);
    const top = await retrieveMemory('注册流程', chunks, { k: 2 });
    const ctx = buildTurnContext(samplePersona, top);
    expect(ctx).toMatch(/stay in character/); // re-injection
    expect(ctx).toMatch(/资料/); // grounding block
  });
});

describe('rag — grounding rate (traceability proxy)', () => {
  it('scores a reply that echoes a chunk as grounded, an off-record one as low', async () => {
    const chunks = buildMemoryChunks(samplePersona);
    const top = await retrieveMemory('注册', chunks, { k: 2 });
    const grounded = groundingRate('注册要填一堆东西，我直接退了', top);
    const offRecord = groundingRate('我觉得比特币明年会涨到十万美元', top);
    expect(grounded).toBeGreaterThan(offRecord);
    expect(grounded).toBeGreaterThan(0.5);
  });

  it('lexicalSimilarity works on Chinese (character bigrams)', () => {
    expect(lexicalSimilarity('注册要填一堆东西', '注册要填很多东西')).toBeGreaterThan(0.3);
    expect(lexicalSimilarity('注册麻烦', '比特币涨')).toBe(0);
  });
});

describe('rag — pressure awareness (content trigger + capped fatigue)', () => {
  // fictional, extends the made-up 面馆老板 fixture
  const probePersona = PersonaRecord.parse({
    ...samplePersona,
    emotion_core: {
      core_fear: '店黄了',
      wound: '被差评说面不正宗，懒得再回',
      restoration: '收摊后清静会儿',
      triggers: { annoy: ['浪费时间', '啰嗦绕弯'], delight: [] },
    },
  });

  it('detectProbeHits fires only when the message touches an annoy-trigger', () => {
    expect(detectProbeHits('你这说了半天净是废话浪费时间', probePersona).length).toBeGreaterThan(0);
    expect(detectProbeHits('今天天气不错', probePersona).length).toBe(0);
  });

  it('buildTurnContext injects a defence note on a probe hit', () => {
    expect(buildTurnContext(probePersona, [], { userMsg: '你别浪费时间了' })).toMatch(/踩到你的痛处/);
  });

  it('adds a single capped fatigue note after the threshold, not before', () => {
    expect(buildTurnContext(probePersona, [], { turnIndex: 3 })).not.toMatch(/聊很久了/);
    expect(buildTurnContext(probePersona, [], { turnIndex: 20 })).toMatch(/聊很久了/);
  });

  // v2.4.4 — dynamic anti-echo: name & ban an over-used opener this turn
  it('injects a dynamic anti-echo note naming the over-used opener', () => {
    const ctx = buildTurnContext(probePersona, [], {
      priorReplies: ['没必要这样', '没必要啊', '没必要折腾'],
    });
    expect(ctx).toMatch(/换个开头/);
    expect(ctx).toContain('没必要');
  });

  it('stays quiet when openings are varied', () => {
    const ctx = buildTurnContext(probePersona, [], {
      priorReplies: ['行吧', '我寻思着', '算了'],
    });
    expect(ctx).not.toMatch(/换个开头/);
  });
});

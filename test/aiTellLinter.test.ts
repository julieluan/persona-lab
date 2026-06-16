import { describe, it, expect } from 'vitest';
import { lintAiTells, aiTellRate, passesAiTellGate, detectRepetitionTells } from '../src/aiTellLinter.js';

describe('aiTellLinter', () => {
  it('a real human-style reply scores 0', () => {
    expect(lintAiTells('这玩意儿我用不来，太麻烦了，收了摊再说吧').score).toBe(0);
    expect(passesAiTellGate('还行吧，回头试试')).toBe(true);
  });

  it('catches "as an AI" / 作为AI', () => {
    expect(lintAiTells('As an AI language model, I cannot have opinions.').hits.map((h) => h.category)).toContain('as_an_ai');
    expect(lintAiTells('作为一个AI助手，我很乐意帮你').hits.map((h) => h.category)).toContain('as_an_ai');
  });

  it('catches bullet and numbered lists', () => {
    expect(lintAiTells('- 第一点\n- 第二点').hits.map((h) => h.category)).toContain('bullet_list');
    expect(lintAiTells('1. 首先\n2. 其次').hits.map((h) => h.category)).toContain('numbered_list');
  });

  it('catches great-question / happy-to / helpful closer', () => {
    expect(lintAiTells('Great question! I would be happy to help.').score).toBeGreaterThanOrEqual(2);
    expect(lintAiTells('希望这对你有帮助！还有什么我能帮你的吗？').score).toBeGreaterThanOrEqual(2);
  });

  it('catches symmetric both-sides hedging', () => {
    expect(
      lintAiTells('一方面这个产品很方便，另一方面它也有一些缺点').hits.map((h) => h.category),
    ).toContain('symmetric_hedge');
  });

  it('aiTellRate averages across replies', () => {
    const rate = aiTellRate(['这个我不懂', '作为AI，我无法回答', '- a\n- b']);
    expect(rate).toBeGreaterThan(0);
    expect(rate).toBeLessThanOrEqual(3);
  });
});

// v2.4.4 — 结构性重复(合成人甲「没必要」实弹):per-reply linter 抓不到,需跨轮检测
describe('detectRepetitionTells', () => {
  it('flags an over-used opening phrase (合成人甲 没必要 模式)', () => {
    const r = detectRepetitionTells([
      '没必要介绍啥啦,我就一普通家庭主妇',
      '后悔倒谈不上',
      '没必要思考成那样吧',
      '没必要副业,我带娃就够忙了',
      '没必要这么呛吧',
    ]);
    expect(r.opener).toBe('没必要');
    expect(r.count).toBe(4);
    expect(r.score).toBe(3);
  });

  it('clean conversation with varied openings flags nothing', () => {
    const r = detectRepetitionTells(['行吧,我看看', '这事儿我寻思着', '算了不提了', '你说咋整']);
    expect(r.opener).toBeNull();
    expect(r.score).toBe(0);
  });

  it('needs >=3 replies and >=40% share to fire', () => {
    expect(detectRepetitionTells(['没必要', '没必要']).opener).toBeNull(); // 太少
    // 3 次但只占 1/4 → 不到 40% 不报
    expect(detectRepetitionTells(['没必要a', '没必要b', '没必要c', 'x', 'y', 'z', 'w', 'q']).opener).toBeNull();
  });
});

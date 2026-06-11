import { describe, it, expect } from 'vitest';
import { heldOutSplit, routeRejection, shouldStop } from '../src/iterate.js';
import type { VoiceSample } from '../src/schema.js';

const mk = (text: string): VoiceSample => ({
  text, emotion: 'calm', occasion: 'smalltalk', length_class: 'quip', register: 'to_human', is_identity_challenge: false,
});

describe('iterate — held-out split (judge on data not used to distill)', () => {
  it('reserves every 4th sample for judging, deterministically', () => {
    const samples = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(mk);
    const { distill, heldOut } = heldOutSplit(samples, 4);
    expect(heldOut.map((s) => s.text)).toEqual(['d', 'h']);
    expect(distill.map((s) => s.text)).toEqual(['a', 'b', 'c', 'e', 'f', 'g']);
  });
});

describe('iterate — by-layer rejection routing (anti-sample double-sign)', () => {
  it('spine rejection → regenerate the root, never into prohibitions', () => {
    expect(routeRejection({ layer: 'spine' }).action).toBe('regenerate_root');
  });
  it('voice rejection + 3rd-party confirms → anti-sample', () => {
    expect(routeRejection({ layer: 'voice', thirdPartyConfirms: true }).action).toBe('anti_sample');
  });
  it('voice rejection but 3rd-party can\'t tell → hold (don\'t delete guarded texture)', () => {
    expect(routeRejection({ layer: 'voice', thirdPartyConfirms: false }).action).toBe('hold');
  });
  it('indistinguishable → log as self-image-suspect', () => {
    expect(routeRejection({ layer: 'unknown' }).action).toBe('log_self_image_suspect');
  });
});

describe('iterate — stopping rule (anti-fiddle brake)', () => {
  it('does not stop before two rounds', () => {
    expect(shouldStop([{ twoAFCAccuracy: 0.5 }])).toBe(false);
  });
  it('stops when subject can no longer tell for two rounds running', () => {
    expect(shouldStop([{ twoAFCAccuracy: 0.52 }, { twoAFCAccuracy: 0.5 }])).toBe(true);
  });
  it('keeps going while the subject still spots the agent', () => {
    expect(shouldStop([{ twoAFCAccuracy: 0.8 }, { twoAFCAccuracy: 0.7 }])).toBe(false);
  });
});

import { describe, it, expect } from 'vitest';
import { DRILL_PRESETS, presetHow } from '../src/lib/drillPresets';

describe('drill list', () => {
  it('has the approved drills and none of the skipped ones', () => {
    const names = DRILL_PRESETS.map((d) => d.name.toLowerCase()).join(' | ');
    expect(DRILL_PRESETS).toHaveLength(14);
    for (const banned of ['towel', 'dry', 'weighted', 'underload', 'pulldown', 'run-and-gun', 'crow hop', 'plyo', '2 lb', 'one-arm', 'max distance', 'separation stretch']) expect(names).not.toContain(banned);
    expect(DRILL_PRESETS.find((d) => d.id === 'reverseThrow')?.optional).toBe(true);
  });

  it('every drill says what it is for and whether reps count as throws', () => {
    for (const d of DRILL_PRESETS) {
      expect(d.purpose.length).toBeGreaterThan(3);
      expect(presetHow(d)).toMatch(d.throws ? /counts in your throwing/ : /Not a throw/);
      expect(presetHow(d)).not.toMatch(/\u2014/);
    }
  });
});

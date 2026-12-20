import { describe, expect, it } from 'vitest';
import { daysFromGamePlan, nextBullpen, planForRole, schedule } from '../src/plan/cycle';
import { bandSeries } from '../src/plan/plans';

// 2026-12-19 is a Saturday, 2026-12-23 a Wednesday.
describe('bullpen to bullpen', () => {
  it('lays out Saturday to Wednesday as recovery, strength, get ready, bullpen', () => {
    expect(schedule('2026-12-20', '2026-12-19').map((d) => d.role)).toEqual(['recover', 'strength', 'prep', 'bullpen']);
    expect(schedule('2026-12-21', '2026-12-19').map((d) => d.role)).toEqual(['strength', 'prep', 'bullpen']);
  });

  it('lays out Wednesday to Saturday as recovery, get ready, bullpen', () => {
    expect(schedule('2026-12-24', '2026-12-23').map((d) => [d.date, d.role])).toEqual([['2026-12-24', 'recover'], ['2026-12-25', 'prep'], ['2026-12-26', 'bullpen']]);
  });

  it('on a practice day today is the bullpen', () => {
    expect(nextBullpen('2026-12-19')).toBe('2026-12-19');
    expect(schedule('2026-12-19', null)).toEqual([{ date: '2026-12-19', role: 'bullpen' }]);
  });

  it('without a recent bullpen of his own it counts from the last practice day', () => {
    expect(schedule('2026-12-20', null)[0].role).toBe('recover');
    expect(schedule('2026-12-20', '2026-11-01')[0].role).toBe('recover');
  });

  it('throwing drills only on a Good day', () => {
    const items = (f: 'good' | 'tired' | 'sore', r: 'prep' | 'bullpen') => planForRole(f, r).blocks.flatMap((b) => b.items);
    expect(items('good', 'prep').some((x) => x.drill)).toBe(true);
    expect(items('good', 'bullpen').some((x) => x.drill)).toBe(true);
    for (const f of ['tired', 'sore'] as const) for (const r of ['prep', 'bullpen'] as const) expect(items(f, r).some((x) => x.drill)).toBe(false);
  });

  it('a higher check-in number gets a lighter version of the same day, and pain stops every day', () => {
    expect(planForRole('good', 'prep').blocks.flatMap((b) => b.items).some((x) => x.band)).toBe(true);
    expect(planForRole('sore', 'prep').blocks.flatMap((b) => b.items).some((x) => x.band)).toBe(false);
    expect(planForRole('sore', 'recover').blocks.flatMap((b) => b.items).some((x) => x.band)).toBe(false);
    for (const r of ['bullpen', 'recover', 'strength', 'prep'] as const) expect(planForRole('pain', r).stop).toBe(true);
    expect(JSON.stringify([planForRole('good', 'recover'), planForRole('tired', 'prep')])).not.toContain('\u2014');
  });

  it('bullpen day runs the full warm-up in order: moving, mobility, full band series, then throwing warm-up', () => {
    const ids = planForRole('good', 'bullpen').blocks.flatMap((b) => b.items).map((x) => x.id);
    const at = (id: string) => ids.indexOf(id);
    for (const b of bandSeries) expect(ids).toContain(b.id);
    expect(at('dynamic')).toBeLessThan(at('openBooks'));
    expect(at('openBooks')).toBeLessThan(at(bandSeries[0].id));
    expect(at(bandSeries[bandSeries.length - 1].id)).toBeLessThan(at('catchPlay'));
    expect(at('catchPlay')).toBeLessThan(at('rocker'));
  });

  it('never prescribes weighted or plyo balls, pulldowns, run-and-guns or max-distance throws', () => {
    for (const f of ['good', 'tired', 'sore'] as const) for (const r of ['bullpen', 'recover', 'strength', 'prep'] as const) {
      const text = JSON.stringify(planForRole(f, r)).toLowerCase().replace('no max-distance', '');
      for (const bad of ['weighted', 'plyo', 'pulldown', 'run and gun', 'run-and-gun', 'max-distance', 'max distance', 'crow hop']) expect(text).not.toContain(bad);
    }
  });
});

describe('days from the coach\u2019s game readiness plan', () => {
  const gp = {
    made: '2026-12-20', state: 'building' as const,
    next: { date: '2026-12-23', pitches: 35 },
    road: [{ date: '2026-12-23', pitches: 35 }, { date: '2026-12-27', pitches: 45 }],
    week: [
      { date: '2026-12-20', kind: 'off' as const }, { date: '2026-12-21', kind: 'catch' as const }, { date: '2026-12-22', kind: 'light' as const },
      { date: '2026-12-23', kind: 'outing' as const }, { date: '2026-12-24', kind: 'recovery' as const },
    ],
  };

  it('runs today through his next outing with what to throw each day', () => {
    const days = daysFromGamePlan(gp, '2026-12-20')!;
    expect(days.map((d) => d.role)).toEqual(['off', 'strength', 'prep', 'bullpen']);
    expect(days[3].throwing).toMatch(/35 pitches/);
    expect(days[0].throwing).toMatch(/No throwing/);
  });

  it('falls back to the practice-day guess when the plan is old, missing or stopped', () => {
    expect(daysFromGamePlan(gp, '2026-12-25')).toBeNull();
    expect(daysFromGamePlan(null, '2026-12-20')).toBeNull();
    expect(daysFromGamePlan({ ...gp, state: 'stopped' }, '2026-12-20')).toBeNull();
  });

  it('an off day still gets its own plan, and pain still stops it', () => {
    expect(planForRole('good', 'off').headline).toMatch(/daily arm care/);
    for (const f of ['good', 'tired', 'sore'] as const) for (const r of ['bullpen', 'recover', 'strength', 'prep', 'off'] as const) expect(planForRole(f, r).blocks.flatMap((b) => b.items).length).toBeGreaterThan(0);
    expect(planForRole('pain', 'off').stop).toBe(true);
  });
});

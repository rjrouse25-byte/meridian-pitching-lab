import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { db } from '../src/db';
import { best, blankTest, change, sideGap, whyNoTest, series } from '../src/lib/testDay';
import { TestDayPage, TestHistory } from '../src/pages/TestDay';
import { boiseDate } from '../src/lib/bullpen';
import type { Athlete, CheckIn, Concern } from '../src/types';

const athlete = (id: string, first: string): Athlete => ({
  id, firstName: first, lastName: 'Test', preferredName: '', pronunciation: '', birthDate: '', gradYear: null, level: '', jersey: '', throws: 'R', positions: ['P'],
  photo: null, pronunciationAudio: null, faceCue: '', mnemonic: '', fictional: true, archived: false, createdAt: '', updatedAt: '',
});

describe('test day math', () => {
  it('best of the attempts, ignoring blanks', () => {
    expect(best([null, 41.5, 43])).toBe(43);
    expect(best([null, null, null])).toBeNull();
  });

  it('compares med ball only with the same ball weight', () => {
    const a = { ...blankTest('x', '2027-01-05', 6), mbThrowSide: [40, 41, null] };
    const b = { ...blankTest('x', '2027-02-20', 8), mbThrowSide: [36, null, null] };
    const c = { ...blankTest('x', '2027-04-01', 6), mbThrowSide: [44, 43, 42], jumpIn: [90, null, null] };
    const all = [a, b, c];
    expect(change(all, c, 'mbThrowSide')).toMatchObject({ now: 44, before: 41, diff: 3, beforeDate: '2027-01-05' });
    expect(change(all, b, 'mbThrowSide')).toMatchObject({ now: 36, before: null, diff: null });
    expect(change(all, c, 'jumpIn')).toMatchObject({ now: 90, diff: null });
    expect(series(all, 'x', 'mbThrowSide', 6).map((p) => p.value)).toEqual([41, 44]);
  });

  it('side gap from the two best throws', () => {
    expect(sideGap({ ...blankTest('x', 'd', 6), mbThrowSide: [40, null, null], mbGloveSide: [36, null, null] })).toBe(10);
  });

  it('no testing on a pain, sore or hold day', () => {
    const d = '2027-01-05';
    const ci = (o: Partial<CheckIn>): CheckIn => ({ athleteId: 'x', date: d, at: '', note: '', ...o });
    expect(whyNoTest(d, [ci({ armScale: 2 })], [])).toBeNull();
    expect(whyNoTest(d, [ci({ armScale: 5 })], [])).toMatch(/sore/i);
    expect(whyNoTest(d, [ci({ armScale: 1, flag: 'pain' })], [])).toMatch(/pain/i);
    const hold = { athleteId: 'x', blocking: true, resolvedAt: null } as Concern;
    expect(whyNoTest(d, [], [hold])).toMatch(/hold/i);
  });
});

describe('test day screen', () => {
  beforeEach(async () => { await db.delete(); await db.open(); localStorage.clear(); });
  afterEach(cleanup);

  it('enters attempts for a pitcher and shows them on his page', async () => {
    await db.athletes.bulkAdd([athlete('a1', 'Avery'), athlete('a2', 'Blake')]);
    render(<TestDayPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Avery Test/ }));
    fireEvent.click(screen.getAllByRole('button', { name: 'How to measure' })[1]);
    expect(screen.getByText(/back of the heel/)).toBeTruthy();
    const j1 = screen.getByLabelText('Jumps, attempt 1');
    fireEvent.change(j1, { target: { value: '88' } }); fireEvent.blur(j1);
    const j2 = screen.getByLabelText('Jumps, attempt 2');
    fireEvent.change(j2, { target: { value: '91.5' } }); fireEvent.blur(j2);
    const m1 = screen.getByLabelText('Throwing side, attempt 1');
    fireEvent.change(m1, { target: { value: '42' } }); fireEvent.blur(m1);
    await waitFor(async () => {
      const t = await db.tests.get(`a1:${boiseDate()}`);
      expect(t?.jumpIn).toEqual([88, 91.5, null]);
      expect(t?.mbThrowSide).toEqual([42, null, null]);
      expect(t?.ballLb).toBe(6);
    });
    render(<TestHistory athleteId="a1" />);
    expect(await screen.findByText('91.5')).toBeTruthy();
  });

  it('blocks testing for a pitcher with a sore check-in today', async () => {
    await db.athletes.add(athlete('a1', 'Avery'));
    await db.checkins.add({ athleteId: 'a1', date: boiseDate(), at: '', note: '', armScale: 6 });
    render(<TestDayPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Avery Test/ }));
    expect(screen.getByRole('alert').textContent).toMatch(/sore/i);
    expect(screen.queryByLabelText('Jumps, attempt 1')).toBeNull();
  });
});

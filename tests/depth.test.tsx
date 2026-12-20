import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { db } from '../src/db';
import { clearAll, deleteAthlete, exportAll, importAll } from '../src/lib/backup';
import { seedFictional } from '../src/lib/seed';
import { chartText, clearSpot, counts, draftChart, emptyChart, findSpot, moveSpot, neededSpots, normalize, placeAt, setCount, setBusy, withoutMissing, type DraftPitcher } from '../src/lib/depth';

describe('depth chart logic', () => {
  it('sizes each level from its busiest 4 and 7 days on the schedule', () => {
    expect(neededSpots({ four: 3, seven: 4 })).toEqual({ starters: 4, relievers: 3, closers: 1 });
    expect(neededSpots({ four: 3, seven: 5 })).toEqual({ starters: 4, relievers: 4, closers: 1 });
    expect(neededSpots({ four: 2, seven: 2 })).toEqual({ starters: 3, relievers: 2, closers: 1 });
    expect(neededSpots({ four: 0, seven: 0 })).toEqual({ starters: 0, relievers: 0, closers: 0 });
    const c = emptyChart();
    expect(counts(c)).toEqual({ spots: 25, filled: 0 });
    expect(c.busy.Varsity.source).toBe('2027 schedule');
    expect(c.teams.Freshman.relievers).toHaveLength(4);
    const less = setBusy(c, 'Freshman', 'seven', 2);
    expect(less.busy.Freshman).toEqual({ four: 2, seven: 2, source: 'set by coach' });
    expect(less.teams.Freshman.starters).toHaveLength(3);
    expect(less.teams.Freshman.relievers).toHaveLength(2);
  });

  it('reads an older saved chart without closers', () => {
    const old = { id: 'main', teams: { Varsity: { starters: ['a'], relievers: [] }, JV: { starters: [], relievers: [] }, Freshman: { starters: [], relievers: [] } }, updatedAt: '' } as never;
    const c = normalize(old);
    expect(c.teams.Varsity.closers).toEqual([]);
    expect(c.busy.Varsity.four).toBe(3);
    expect(findSpot(old, 'a')).toEqual({ team: 'Varsity', role: 'starters', index: 0 });
  });

  it('drafts everyone: ranked fill varsity first, hardest leftover closes, freshman team takes only freshmen, nobody left off', () => {
    const P = (id: string, grade: number, place: number | null, topMph: number | null): DraftPitcher => ({ id, grade, place, topMph, name: id });
    const ranked = Array.from({ length: 10 }, (_, i) => P(`r${i + 1}`, i % 2 ? 11 : 10, i + 1, 80 - i));
    ranked[6].topMph = 90; // r7 throws hardest of the leftovers
    const unranked = [P('sen', 12, null, null), P('fr1', 9, null, null), P('fr2', 9, null, null), P('soph', 10, null, null)];
    const c = draftChart(emptyChart(), [...unranked, ...ranked]);
    expect(c.teams.Varsity.starters).toEqual(['r1', 'r2', 'r3', 'r4']);
    expect(c.teams.Varsity.closers).toEqual(['r7']);
    expect(c.teams.Varsity.relievers).toEqual(['r5', 'r6', 'r8']);
    expect(c.teams.JV.starters.slice(0, 2)).toEqual(['r9', 'r10']);
    expect(c.teams.Freshman.starters).toEqual(['fr1', 'fr2', '', '']);
    for (const p of [...ranked, ...unranked]) expect(findSpot(c, p.id)).not.toBeNull();
    expect(c.draftedAt).toBeTruthy();
    // A sophomore never lands on the freshman team, even when JV and varsity are full: JV grows a spot.
    const many = Array.from({ length: 20 }, (_, i) => P(`s${i}`, 10, null, null));
    const d = draftChart(emptyChart(), many);
    expect(d.teams.Freshman.starters.filter(Boolean)).toHaveLength(0);
    for (const p of many) expect(findSpot(d, p.id)).not.toBeNull();
  });

  it('holds a pitcher in one spot only: moving him opens his old spot, a filled spot swaps', () => {
    let c = placeAt(emptyChart(), { team: 'Varsity', role: 'starters', index: 0 }, 'a');
    c = placeAt(c, { team: 'JV', role: 'relievers', index: 1 }, 'b');
    c = placeAt(c, { team: 'JV', role: 'starters', index: 0 }, 'a');
    expect(c.teams.Varsity.starters[0]).toBe('');
    expect(findSpot(c, 'a')).toEqual({ team: 'JV', role: 'starters', index: 0 });
    c = placeAt(c, { team: 'JV', role: 'starters', index: 0 }, 'b');
    expect(c.teams.JV.starters[0]).toBe('b');
    expect(c.teams.JV.relievers[1]).toBe('a');
    expect(counts(c).filled).toBe(2);
  });

  it('a new pitcher put in a filled spot sends the old one back to not placed', () => {
    let c = placeAt(emptyChart(), { team: 'Varsity', role: 'starters', index: 0 }, 'a');
    c = placeAt(c, { team: 'Varsity', role: 'starters', index: 0 }, 'z');
    expect(findSpot(c, 'a')).toBeNull();
  });

  it('moves up and down, clears, and shrinks open spots before filled ones', () => {
    let c = placeAt(emptyChart(), { team: 'Varsity', role: 'starters', index: 0 }, 'a');
    c = placeAt(c, { team: 'Varsity', role: 'starters', index: 2 }, 'b');
    expect(c.teams.Varsity.closers).toHaveLength(1);
    c = moveSpot(c, { team: 'Varsity', role: 'starters', index: 2 }, -1);
    expect(c.teams.Varsity.starters).toEqual(['a', 'b', '', '']);
    c = setCount(c, 'Varsity', 'starters', 1);
    expect(c.teams.Varsity.starters).toEqual(['a']);
    c = setCount(c, 'Varsity', 'starters', 3);
    expect(c.teams.Varsity.starters).toEqual(['a', '', '']);
    c = clearSpot(c, { team: 'Varsity', role: 'starters', index: 0 });
    expect(counts(c).filled).toBe(0);
    expect(setCount(c, 'JV', 'relievers', 99).teams.JV.relievers).toHaveLength(12);
  });

  it('opens spots of pitchers who were archived or deleted', () => {
    const c = placeAt(emptyChart(), { team: 'JV', role: 'starters', index: 0 }, 'gone');
    expect(withoutMissing(c, new Set(['other'])).teams.JV.starters[0]).toBe('');
  });

  it('writes plain text with names and open spots only', () => {
    const c = placeAt(emptyChart(), { team: 'Varsity', role: 'starters', index: 0 }, 'a');
    const text = chartText(c, () => 'Mason Brooks', 'Dec 19');
    expect(text).toContain('VARSITY');
    expect(text).toContain('CL1  open');
    expect(text).toContain('SP1  Mason Brooks');
    expect(text).toContain('RP1  open');
  });
});

describe('depth chart screen', () => {
  beforeEach(async () => {
    await clearAll(db);
    await seedFictional(db);
    window.location.hash = '#/depth';
  });
  afterEach(() => cleanup());

  it('opens from its own tab with a first draft that has every pitcher, then lets the coach change it', async () => {
    window.location.hash = '#/progress';
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('link', { name: 'Depth' }));
    expect(await screen.findByText(/12 of 25 spots filled · every pitcher placed/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Varsity\s*6 of 8/ })).toBeTruthy();
    const saved = await waitFor(async () => { const c = await db.depth.get('main'); expect(c).toBeTruthy(); return c!; });
    // Seniors and juniors toward varsity, sophomores JV, freshmen the freshman team.
    expect(findSpot(saved, 'demo-mason-brooks')!.team).toBe('Varsity');
    expect(findSpot(saved, 'demo-diego-ramirez')!.team).toBe('JV');
    expect(findSpot(saved, 'demo-ethan-cho')!.team).toBe('Freshman');
    expect(screen.getAllByText('Schedule: 3 games in 4 days, 4 in 7. Needs 4 starters, 1 closer, 3 relievers.', { selector: 'summary' })).toHaveLength(2);
    expect(screen.getByText('Schedule: 3 games in 4 days, 5 in 7. Needs 4 starters, 1 closer, 4 relievers.', { selector: 'summary' })).toBeTruthy();
    expect(screen.getByText('Games from the 2026 schedule, 2027 not posted. Changing these resizes Freshman.')).toBeTruthy();

    // One level at a time.
    await user.click(screen.getByRole('button', { name: /^JV\s*\d+ of \d+$/ }));
    expect(screen.queryByRole('heading', { name: 'Varsity' })).toBeNull();
    await user.click(screen.getByRole('button', { name: /^JV\s*\d+ of \d+$/ }));
    expect(await screen.findByRole('heading', { name: 'Varsity' })).toBeTruthy();

    // Clear Varsity SP1, then put Diego there from the not-placed list.
    const first = saved.teams.Varsity.starters[0];
    await user.click(screen.getAllByRole('button', { name: /^Varsity SP1: .*Move$/ })[0]);
    await user.click(await screen.findByRole('button', { name: 'Take off the board' }));
    await waitFor(async () => expect((await db.depth.get('main'))!.teams.Varsity.starters[0]).toBe(''));
    expect(await screen.findByText(/1 not placed/)).toBeTruthy();
    await user.click(screen.getAllByRole('button', { name: 'Choose pitcher' })[0]);
    await user.click(await screen.findByRole('button', { name: /Diego Ramirez/ }));
    await waitFor(async () => expect((await db.depth.get('main'))!.teams.Varsity.starters[0]).toBe('demo-diego-ramirez'));
    expect(first).not.toBe('demo-diego-ramirez');
    expect(await screen.findByRole('button', { name: /^Varsity SP1: Diego Ramirez/ }, { timeout: 3000 })).toBeTruthy();

    // Two taps: Grayson (sophomore, JV, no data) to varsity starter. Starters are full, so a spot is added.
    await user.click(screen.getByRole('button', { name: /Grayson Hale\. Move$/ }));
    expect(await screen.findByText(/Freshman team is freshmen only/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Freshman starter' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Varsity starter' }));
    await waitFor(async () => {
      const c = (await db.depth.get('main'))!;
      expect(c.teams.Varsity.starters).toHaveLength(5);
      expect(c.teams.Varsity.starters[4]).toBe('demo-grayson-hale');
      expect(findSpot(c, 'demo-grayson-hale')!.team).toBe('Varsity');
    });
    expect(await screen.findByRole('button', { name: /^Varsity SP5: Grayson Hale/ })).toBeTruthy();

    // Fewer freshman games in the busiest 4 days: fewer starter spots.
    await user.click(screen.getByRole('button', { name: 'Fewer games, Freshman busiest 4 days' }));
    await waitFor(async () => expect((await db.depth.get('main'))!.teams.Freshman.starters).toHaveLength(3));

    // Redo puts everyone back on, and undo restores the coach's board.
    await user.click(screen.getByRole('button', { name: 'Redo draft' }));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect((await db.depth.get('main'))!.teams.Varsity.starters[0]).toBe('demo-diego-ramirez'));

    const json = await exportAll(db);
    await importAll(db, json);
    expect((await db.depth.get('main'))!.teams.Varsity.starters[0]).toBe('demo-diego-ramirez');
    await deleteAthlete(db, 'demo-diego-ramirez');
    expect((await db.depth.get('main'))!.teams.Varsity.starters[0]).toBe('');
  });

  it('never shows arm check-ins on the board', async () => {
    await db.checkins.add({ athleteId: 'demo-mason-brooks', date: '2026-12-18', at: '2026-12-18', armScale: 7, areas: ['elbow'], flag: '', note: '' });
    await db.depth.put(placeAt(emptyChart(), { team: 'Varsity', role: 'starters', index: 0 }, 'demo-mason-brooks'));
    render(<App />);
    expect(await screen.findByText('Mason Brooks')).toBeTruthy();
    expect(screen.queryByText(/elbow|arm 7/i)).toBeNull();
  });
});

describe('two-tap move', () => {
  it('takes the first open spot, adds one when full, and leaves his old spot open', async () => {
    const { moveTo } = await import('../src/lib/depth');
    let c = placeAt(emptyChart(), { team: 'JV', role: 'starters', index: 0 }, 'carter');
    c = moveTo(c, 'carter', 'Varsity', 'relievers');
    expect(c.teams.Varsity.relievers[0]).toBe('carter');
    expect(c.teams.JV.starters[0]).toBe('');
    for (const id of ['a', 'b', 'c', 'd']) c = moveTo(c, id, 'Varsity', 'starters');
    c = moveTo(c, 'carter', 'Varsity', 'starters');
    expect(c.teams.Varsity.starters).toEqual(['a', 'b', 'c', 'd', 'carter']);
    expect(c.teams.Varsity.relievers[0]).toBe('');
  });
});

import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { db } from '../src/db';
import { clearAll, deleteAthlete, exportAll, importAll } from '../src/lib/backup';
import { seedFictional } from '../src/lib/seed';
import { chartText, clearSpot, counts, emptyChart, findSpot, moveSpot, placeAt, setCount, withoutMissing } from '../src/lib/depth';

describe('depth chart logic', () => {
  it('starts with 4 + 4 varsity, 3 + 3 JV and 3 + 3 freshman open spots', () => {
    const c = emptyChart();
    expect(counts(c)).toEqual({ spots: 20, filled: 0 });
    expect(c.teams.Varsity.starters).toHaveLength(4);
    expect(c.teams.Freshman.relievers).toHaveLength(3);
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

  it('opens from Stats, places a pitcher, moves him, and keeps it after a backup', async () => {
    window.location.hash = '#/progress';
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'Depth chart' }));
    expect(await screen.findByText(/Projected. You place every pitcher/)).toBeTruthy();
    expect(screen.getByText('0 of 20 spots filled · 12 pitchers not placed')).toBeTruthy();

    // Varsity SP1 is the first open spot.
    await user.click(screen.getAllByRole('button', { name: 'Choose pitcher' })[0]);
    expect(await screen.findByRole('heading', { name: 'Varsity SP1' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Mason Brooks/ }));
    expect(await screen.findByText('1 of 20 spots filled · 11 pitchers not placed')).toBeTruthy();
    expect(screen.getAllByText(/no bullpen charted yet/).length).toBe(12);
    expect((await db.depth.get('main'))!.teams.Varsity.starters[0]).toBe('demo-mason-brooks');

    await user.click(screen.getByRole('button', { name: 'Move Mason Brooks down' }));
    await waitFor(async () => expect((await db.depth.get('main'))!.teams.Varsity.starters[1]).toBe('demo-mason-brooks'));

    // Place from the not-placed list: Jack into Varsity SP1.
    const notPlaced = screen.getByRole('heading', { name: /Not placed/ }).closest('section')!;
    await user.click(within(notPlaced).getByRole('button', { name: /Jack Thornton/ }));
    const varsity = (await screen.findByRole('heading', { name: 'Varsity' })).closest('section')!;
    await user.click(within(varsity as HTMLElement).getByRole('button', { name: 'SP1 open' }));
    await waitFor(async () => expect((await db.depth.get('main'))!.teams.Varsity.starters[0]).toBe('demo-jack-thornton'));

    // One fewer varsity reliever.
    await user.click(screen.getByRole('button', { name: 'Fewer Varsity relievers' }));
    await waitFor(async () => expect((await db.depth.get('main'))!.teams.Varsity.relievers).toHaveLength(3));

    const json = await exportAll(db);
    await importAll(db, json);
    expect((await db.depth.get('main'))!.teams.Varsity.starters[0]).toBe('demo-jack-thornton');

    await deleteAthlete(db, 'demo-jack-thornton');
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

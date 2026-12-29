import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../src/db';
import { playerCode } from '../src/lib/bullpen';
import { idForCode, rebuildFromServer, splitShortName, teamKey, teamKeyFromText } from '../src/lib/sync';
import type { HelperCard } from '../src/lib/helper';

// A made-up team: invented names and codes only.
const KEY = 'ab'.repeat(24);
const codeA = playerCode('fake-one');
const codeB = playerCode('fake-two');
const card = (id: string, code: string, n: number): HelperCard => ({
  id, code, date: '2026-12-19', effort: '80%', start: 'Windup', rubber: 'Middle', limit: 20, stopped: false, note: '',
  pitches: Array.from({ length: n }, (_, i) => ({ seq: i + 1, type: 'Fastball', call: 'Z' as const, mph: 70 + i })),
});

function fakeServer() {
  const calls: string[] = [];
  const call = async <T,>(fn: string, body: Record<string, unknown>): Promise<T> => {
    calls.push(fn);
    expect(body.team_key).toBe(KEY);
    if (fn === 'pull_roster') return [[codeA, 'Testy Q.'], [codeB, 'Madeup Z.']] as T;
    if (fn === 'pull_cards') return [{ id: 'c1', card: card('c1', codeA, 12) }, { id: 'c2', card: card('c2', codeB, 8) }, { id: 'c3', card: card('c3', 'P-ZZZ', 5) }] as T;
    throw new Error('only reads are allowed: ' + fn);
  };
  return { call, calls };
}

describe('rebuild from helper sync', () => {
  beforeEach(async () => { await db.delete(); await db.open(); localStorage.clear(); });

  it('reads the team key from a helper link', () => {
    expect(teamKeyFromText(`https://x.github.io/app/#/helper?t=${KEY}&r=abc`)).toBe(KEY);
    expect(teamKeyFromText('hello')).toBeNull();
  });

  it('makes ids that keep the same player codes, and splits short names', () => {
    expect(playerCode(idForCode('P-7KQ'))).toBe('P-7KQ');
    expect(splitShortName('Testy Q.')).toEqual({ firstName: 'Testy', lastName: 'Q' });
    expect(splitShortName('Solo')).toEqual({ firstName: 'Solo', lastName: '' });
  });

  it('adds names and helper bullpens, uses only reads, and reconnects helper sync', async () => {
    const s = fakeServer();
    const r = await rebuildFromServer(db, KEY, s.call);
    expect(s.calls).toEqual(['pull_roster', 'pull_cards']);
    expect(r).toMatchObject({ pitchersAdded: 2, bullpensAdded: 2, pitches: 20, unknownCodes: 1, relinked: true });
    const names = (await db.athletes.toArray()).map((a) => `${a.firstName} ${a.lastName}`).sort();
    expect(names).toEqual(['Madeup Z', 'Testy Q']);
    expect(await db.pitches.count()).toBe(20);
    expect(teamKey()).toBe(KEY);
  });

  it('never replaces or removes what is already on the phone, and running twice adds nothing', async () => {
    const s = fakeServer();
    // Already here: one of the pitchers with a full name, and a bullpen of his with an extra pitch.
    await db.athletes.add({ id: 'fake-one', firstName: 'Testy', lastName: 'Quill', preferredName: '', pronunciation: '', birthDate: '', gradYear: null, level: '', jersey: '', throws: 'R', positions: ['P'], photo: null, pronunciationAudio: null, faceCue: '', mnemonic: '', fictional: false, archived: false, createdAt: '', updatedAt: '' });
    localStorage.setItem('sync.teamKey', 'cd'.repeat(24));
    const first = await rebuildFromServer(db, KEY, s.call);
    expect(first).toMatchObject({ pitchersAdded: 1, pitchersKept: 1, relinked: false });
    expect((await db.athletes.get('fake-one'))?.lastName).toBe('Quill');
    expect(teamKey()).toBe('cd'.repeat(24));
    const before = await db.pitches.count();
    const again = await rebuildFromServer(db, KEY, s.call);
    expect(again).toMatchObject({ pitchersAdded: 0, bullpensAdded: 0, bullpensKept: 2 });
    expect(await db.pitches.count()).toBe(before);
  });
});

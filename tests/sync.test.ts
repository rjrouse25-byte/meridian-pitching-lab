import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../src/db';
import { clearAll } from '../src/lib/backup';
import { boiseDate, loadDay, playerCode } from '../src/lib/bullpen';
import { loadCards, saveCards, type HelperCard } from '../src/lib/helper';
import { seedFictional } from '../src/lib/seed';
import { ensureTeamKey, helperLink, helperRoster, helperTeam, pullHelperCards, pushPending, readHelperLink, shortName } from '../src/lib/sync';

const A = 'demo-mason-brooks';
const KEY = 'a'.repeat(48);
let server: Map<string, { code: string; card_date: string; card: HelperCard }>;
let offline = false;
let bodies: string[] = [];

beforeEach(async () => {
  await clearAll(db);
  await seedFictional(db);
  localStorage.clear();
  server = new Map();
  offline = false;
  bodies = [];
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    if (offline) throw new TypeError('offline');
    bodies.push(init.body);
    const fn = url.split('/rpc/')[1];
    const b = JSON.parse(init.body);
    const json = (v: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(v) });
    if (fn === 'create_team') return json(KEY);
    if (b.team_key !== KEY) return { ok: false, status: 400, text: async () => '' };
    if (fn === 'push_card') { server.set(b.card_id, { code: b.code, card_date: b.card_date, card: b.card }); return { ok: true, status: 204, text: async () => '' }; }
    if (fn === 'pull_cards') return json([...server.entries()].map(([id, v]) => ({ id, ...v })));
    return { ok: false, status: 404, text: async () => '' };
  });
});
afterEach(() => vi.unstubAllGlobals());

function helperCard(pitches: HelperCard['pitches'], extra: Partial<HelperCard> = {}): HelperCard {
  return { id: 'card-0001', code: playerCode(A), date: boiseDate(), effort: 'Moderate', start: 'Stretch', rubber: '', limit: 20, note: '', stopped: false, pitches, dirty: true, version: 1, ...extra };
}

describe('helper sync', () => {
  it('the link carries first name and last initial only, after the #', async () => {
    const key = await ensureTeamKey();
    const link = helperLink('https://example.test/app/', key, await db.athletes.toArray());
    const [, frag] = link.split('#');
    expect(link.split('#')[0]).toBe('https://example.test/app/');
    readHelperLink(frag.split('?')[1]);
    expect(helperTeam()).toBe(KEY);
    const roster = helperRoster();
    expect(roster).toContainEqual([playerCode(A), 'Mason B.']);
    expect(JSON.stringify(roster)).not.toContain('Brooks');
    expect(shortName({ firstName: 'Ana', preferredName: '', lastName: '' })).toBe('Ana');
  });

  it('sends only codes and pitches, mirrors to the coach phone, and follows an undo', async () => {
    localStorage.setItem('helper.team', KEY);
    saveCards([helperCard([{ seq: 1, type: 'Fastball', call: 'T', mph: 70 }, { seq: 2, type: '', call: 'O', mph: null }])]);
    expect(await pushPending()).toBe(1);
    expect(loadCards()[0].dirty).toBe(false);
    expect(bodies.join()).not.toMatch(/Mason|Brooks/);

    localStorage.setItem('sync.teamKey', KEY);
    const r = await pullHelperCards(db);
    expect(r.updated).toBe(1);
    expect((await loadDay(db, A, boiseDate())).usedToday).toBe(2);
    expect((await pullHelperCards(db)).updated).toBe(0); // nothing new, nothing doubled

    // Helper undoes pitch 2.
    saveCards([helperCard([{ seq: 1, type: 'Fastball', call: 'T', mph: 70 }], { version: 2 })]);
    await pushPending();
    await pullHelperCards(db);
    expect(await db.pitches.where('athleteId').equals(A).count()).toBe(1);
  });

  it('keeps cards on the helper phone without signal and sends them later', async () => {
    localStorage.setItem('helper.team', KEY);
    saveCards([helperCard([{ seq: 1, type: 'Fastball', call: 'Z', mph: null }])]);
    offline = true;
    expect(await pushPending()).toBe(0);
    expect(loadCards()[0].dirty).toBe(true);
    offline = false;
    expect(await pushPending()).toBe(1);
    expect(server.size).toBe(1);
  });

  it('a helper stop becomes a hold on the coach phone', async () => {
    localStorage.setItem('helper.team', KEY);
    localStorage.setItem('sync.teamKey', KEY);
    saveCards([helperCard([{ seq: 1, type: 'Fastball', call: 'T', mph: null }], { stopped: true, note: 'elbow' })]);
    await pushPending();
    await pullHelperCards(db);
    await pullHelperCards(db);
    expect((await loadDay(db, A, boiseDate())).gate.status).toBe('hold');
    expect(await db.concerns.count()).toBe(1);
  });
});

describe('helper name list', () => {
  it('updates on the helper phone when the coach adds a player', async () => {
    // Extend the fake server with the roster functions.
    let roster: unknown = [];
    const base = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
      const fn = url.split('/rpc/')[1];
      const b = JSON.parse(init.body);
      if (fn === 'push_roster') { roster = b.roster; return { ok: true, status: 204, text: async () => '' }; }
      if (fn === 'pull_roster') return { ok: true, status: 200, text: async () => JSON.stringify(roster) };
      return base(url, init);
    });
    const { pushRoster, pullRoster, helperRoster } = await import('../src/lib/sync');
    localStorage.setItem('sync.teamKey', KEY);
    localStorage.setItem('helper.team', KEY);
    expect(await pushRoster(db)).toBe(true);
    expect(await pushRoster(db)).toBe(false); // unchanged, not sent again
    await pullRoster();
    expect(helperRoster().length).toBe(12);
    expect(await pullRoster()).toBe(false); // same list: the helper screen must not reset
    await db.athletes.add({ ...(await db.athletes.get(A))!, id: 'new-player', firstName: 'Riley', lastName: 'Stone', fictional: true });
    expect(await pushRoster(db)).toBe(true);
    await pullRoster();
    expect(helperRoster()).toContainEqual([expect.stringMatching(/^P-/), 'Riley S.']);
    expect(JSON.stringify(roster)).not.toContain('Stone');
  });
});

// The projected pitching depth chart. Every spot is placed by the coach; nothing here places anyone.
// Plain functions so the board can be tested without a screen.

export type DepthTeam = 'Varsity' | 'JV' | 'Freshman';
export type DepthRole = 'starters' | 'relievers' | 'closers';

export const DEPTH_TEAMS: DepthTeam[] = ['Varsity', 'JV', 'Freshman'];
export const DEPTH_ROLES: Array<[DepthRole, string, string]> = [
  ['starters', 'Starters', 'SP'],
  ['closers', 'Closer', 'CL'],
  ['relievers', 'Relievers', 'RP'],
];
export const MAX_SPOTS = 12;

/** Each list is the spots in order. '' is an open spot. */
export type TeamSpots = Record<DepthRole, string[]>;

export interface DepthChart {
  id: string; // 'main'
  teams: Record<DepthTeam, TeamSpots>;
  busy: Record<DepthTeam, Busy>; // the schedule's busiest stretches, which set how many arms each level needs
  draftedAt?: string | null; // when the app last filled in a first draft
  updatedAt: string;
}

/** Most games in any 4 days in a row and in any 7 days in a row, and where those numbers came from. */
export interface Busy { four: number; seven: number; source: string }

// From the schedules on MaxPreps, read Dec 19, 2026. Varsity: the posted 2027 schedule (3 games Apr 6-8, and 4 games
// in 7 days Mar 10-16 and Apr 20-26). JV and freshman 2027 are not posted, so last season stands in:
// JV 2026 had 4 games Apr 20-24; freshman 2026 had 5 games Mar 23-28 with a Saturday doubleheader.
export const DEFAULT_BUSY: Record<DepthTeam, Busy> = {
  Varsity: { four: 3, seven: 4, source: '2027 schedule' },
  JV: { four: 3, seven: 4, source: '2026 schedule, 2027 not posted' },
  Freshman: { four: 3, seven: 5, source: '2026 schedule, 2027 not posted' },
};

/**
 * How many arms a level needs, from its busiest stretches and the IDHSAA rest chart (2027 rules, checked Dec 19, 2026).
 * Starters: a start of 50 or more pitches costs 2 to 3 full days of rest, so each game in the busiest 4 days needs
 * its own starter. One spare for rainouts and doubleheaders.
 * Relief: about 2 relief outings per game. Each reliever takes at most 2 in a 7-day stretch (kept under the no-rest
 * line, and never 3 days running), so relief arms = games in the busiest 7 days. One of them is the closer.
 */
export function neededSpots(busy: Pick<Busy, 'four' | 'seven'>): Record<DepthRole, number> {
  const four = clampGames(busy.four);
  const seven = Math.max(four, clampGames(busy.seven));
  if (seven === 0) return { starters: 0, relievers: 0, closers: 0 };
  return { starters: four + 1, relievers: Math.max(2, seven - 1), closers: 1 };
}

function clampGames(n: number): number {
  return Math.max(0, Math.min(10, Math.round(n || 0)));
}

export function emptyChart(now = new Date().toISOString(), busy: Record<DepthTeam, Busy> = DEFAULT_BUSY): DepthChart {
  const teams = {} as Record<DepthTeam, TeamSpots>;
  for (const t of DEPTH_TEAMS) {
    const n = neededSpots(busy[t]);
    teams[t] = { starters: Array(n.starters).fill(''), closers: Array(n.closers).fill(''), relievers: Array(n.relievers).fill('') };
  }
  return { id: 'main', teams, busy: structuredClone(busy), draftedAt: null, updatedAt: now };
}

/** Fills in anything an older saved chart did not have. */
export function normalize(c: DepthChart): DepthChart {
  const teams = {} as Record<DepthTeam, TeamSpots>;
  const busy = {} as Record<DepthTeam, Busy>;
  for (const t of DEPTH_TEAMS) {
    const s = c.teams?.[t] ?? ({} as Partial<TeamSpots>);
    teams[t] = { starters: [...(s.starters ?? [])], closers: [...(s.closers ?? [])], relievers: [...(s.relievers ?? [])] };
    busy[t] = { ...DEFAULT_BUSY[t], ...(c.busy?.[t] ?? {}) };
  }
  return { ...c, teams, busy };
}

function copy(c: DepthChart): DepthChart {
  return { ...normalize(c), updatedAt: new Date().toISOString() };
}

/** Changes a level's busiest-stretch count (the coach's own number now) and resizes its lists to what that needs. */
export function setBusy(c: DepthChart, team: DepthTeam, which: 'four' | 'seven', games: number): DepthChart {
  let next = copy(c);
  const b = { ...next.busy[team], [which]: clampGames(games), source: 'set by coach' };
  if (which === 'four' && b.seven < b.four) b.seven = b.four;
  if (which === 'seven' && b.four > b.seven) b.four = b.seven;
  next.busy[team] = b;
  const n = neededSpots(b);
  for (const [r] of DEPTH_ROLES) next = setCount(next, team, r, n[r]);
  return next;
}

// ---------------------------------------------------------------------------
// First draft. The coach changes any of it.

export interface DraftPitcher {
  id: string;
  grade: number | null; // 9 to 12
  place: number | null; // Best overall place, null without enough bullpen data
  topMph: number | null;
  name: string; // for a steady order when nothing else separates them
}

/** Which levels a grade may fill, best first. Freshman team is 9th graders only. */
function levelsFor(grade: number | null): DepthTeam[] {
  if (grade === 9) return ['Varsity', 'JV', 'Freshman'];
  return ['Varsity', 'JV'];
}

/**
 * Places every pitcher. Ranked pitchers (Best overall) fill varsity first, then JV, then the freshman team.
 * Pitchers without enough bullpen data follow by grade: juniors and seniors toward varsity, sophomores JV,
 * freshmen the freshman team. Inside a level, the best-ranked are starters, the hardest remaining thrower closes,
 * the rest relieve. Nobody is left off: if every allowed spot is full, his level gets another reliever spot.
 */
export function draftChart(base: DepthChart, pitchers: readonly DraftPitcher[], now = new Date().toISOString()): DepthChart {
  const c = normalize(base);
  const ranked = pitchers.filter((p) => p.place !== null).sort((a, b) => a.place! - b.place!);
  const unranked = pitchers.filter((p) => p.place === null)
    .sort((a, b) => (b.grade ?? 0) - (a.grade ?? 0) || (b.topMph ?? 0) - (a.topMph ?? 0) || a.name.localeCompare(b.name));
  const size = (t: DepthTeam) => c.teams[t].starters.length + c.teams[t].closers.length + c.teams[t].relievers.length;
  const members: Record<DepthTeam, DraftPitcher[]> = { Varsity: [], JV: [], Freshman: [] };
  const add = (p: DraftPitcher, order: DepthTeam[]) => {
    const allowed = levelsFor(p.grade);
    const open = order.filter((t) => allowed.includes(t)).find((t) => members[t].length < size(t));
    const t = open ?? order.filter((x) => allowed.includes(x)).at(-1)!;
    members[t].push(p);
  };
  for (const p of ranked) add(p, ['Varsity', 'JV', 'Freshman']);
  for (const p of unranked) {
    const g = p.grade ?? 10;
    add(p, g >= 11 ? ['Varsity', 'JV'] : g === 10 ? ['JV', 'Varsity'] : ['Freshman', 'JV', 'Varsity']);
  }
  const teams = {} as Record<DepthTeam, TeamSpots>;
  for (const t of DEPTH_TEAMS) {
    const list = [...members[t]]; // ranked first, in place order, then unranked
    const nS = c.teams[t].starters.length;
    const nC = c.teams[t].closers.length;
    const starters = list.splice(0, Math.min(nS, list.filter((p) => p.place !== null).length || 0));
    // Closer: hardest top fastball among the rest who have one.
    const closers: DraftPitcher[] = [];
    for (let i = 0; i < nC; i++) {
      const withVelo = list.filter((p) => p.topMph !== null).sort((a, b) => b.topMph! - a.topMph!);
      if (!withVelo.length) break;
      closers.push(withVelo[0]);
      list.splice(list.indexOf(withVelo[0]), 1);
    }
    // Open starter spots take whoever is left first, then closer, then relievers.
    while (starters.length < nS && list.length) starters.push(list.shift()!);
    while (closers.length < nC && list.length) closers.push(list.shift()!);
    const pad = (ids: string[], n: number) => [...ids, ...Array(Math.max(0, n - ids.length)).fill('')];
    const relievers = list.map((p) => p.id);
    teams[t] = {
      starters: pad(starters.map((p) => p.id), nS),
      closers: pad(closers.map((p) => p.id), nC),
      relievers: pad(relievers, c.teams[t].relievers.length),
    };
  }
  return { ...c, teams, draftedAt: now, updatedAt: now };
}

export interface Spot { team: DepthTeam; role: DepthRole; index: number }

export function findSpot(c: DepthChart, athleteId: string): Spot | null {
  if (!athleteId) return null;
  c = normalize(c);
  for (const team of DEPTH_TEAMS) for (const [role] of DEPTH_ROLES) {
    const index = c.teams[team][role].indexOf(athleteId);
    if (index >= 0) return { team, role, index };
  }
  return null;
}

export function spotLabel(s: Spot): string {
  const short = DEPTH_ROLES.find(([r]) => r === s.role)![2];
  return `${s.team} ${short}${s.index + 1}`;
}

/**
 * Puts a pitcher in a spot. A pitcher holds one spot on the board: if he already had one,
 * whoever was in the new spot moves to his old one (a swap), otherwise his old spot opens.
 */
export function placeAt(c: DepthChart, to: Spot, athleteId: string): DepthChart {
  const next = copy(c);
  const from = findSpot(next, athleteId);
  const list = next.teams[to.team][to.role];
  if (to.index < 0 || to.index >= list.length) return c;
  const was = list[to.index];
  if (from) next.teams[from.team][from.role][from.index] = was;
  list[to.index] = athleteId;
  return next;
}

export function clearSpot(c: DepthChart, s: Spot): DepthChart {
  const next = copy(c);
  next.teams[s.team][s.role][s.index] = '';
  return next;
}

/** Moves a spot one place up or down inside the same list. */
export function moveSpot(c: DepthChart, s: Spot, by: -1 | 1): DepthChart {
  const list = c.teams[s.team][s.role];
  const j = s.index + by;
  if (j < 0 || j >= list.length) return c;
  const next = copy(c);
  const l = next.teams[s.team][s.role];
  [l[s.index], l[j]] = [l[j], l[s.index]];
  return next;
}

/** Changes how many spots a list has. Shrinking takes open spots first, then the last ones. */
export function setCount(c: DepthChart, team: DepthTeam, role: DepthRole, n: number): DepthChart {
  const want = Math.max(0, Math.min(MAX_SPOTS, Math.round(n)));
  const next = copy(c);
  let list = next.teams[team][role];
  while (list.length < want) list.push('');
  while (list.length > want) {
    const open = list.lastIndexOf('');
    list = open >= 0 ? list.filter((_, i) => i !== open) : list.slice(0, -1);
  }
  next.teams[team][role] = list;
  return next;
}

/** Opens any spot held by someone who is no longer an active pitcher. */
export function withoutMissing(c: DepthChart, activeIds: ReadonlySet<string>): DepthChart {
  let changed = false;
  const next = copy(c);
  for (const t of DEPTH_TEAMS) for (const [r] of DEPTH_ROLES) {
    next.teams[t][r] = next.teams[t][r].map((id) => {
      if (id && !activeIds.has(id)) { changed = true; return ''; }
      return id;
    });
  }
  return changed ? next : c;
}

export function counts(c: DepthChart): { spots: number; filled: number } {
  c = normalize(c);
  let spots = 0;
  let filled = 0;
  for (const t of DEPTH_TEAMS) for (const [r] of DEPTH_ROLES) {
    spots += c.teams[t][r].length;
    filled += c.teams[t][r].filter(Boolean).length;
  }
  return { spots, filled };
}

/** Plain text for sending to the other coaches. Names only: no arm or health information. */
export function chartText(c: DepthChart, name: (id: string) => string, date: string): string {
  c = normalize(c);
  const lines = [`Pitching depth chart (projected, ${date})`];
  for (const t of DEPTH_TEAMS) {
    lines.push('', t.toUpperCase());
    for (const [r, label, short] of DEPTH_ROLES) {
      const list = c.teams[t][r];
      if (!list.length) continue;
      lines.push(`${label}:`);
      list.forEach((id, i) => lines.push(`  ${short}${i + 1}  ${id ? name(id) : 'open'}`));
    }
  }
  return lines.join('\n');
}

/** Two-tap move: puts him in the first open spot of that level and role, adding a spot when it is full. */
export function moveTo(c: DepthChart, athleteId: string, team: DepthTeam, role: DepthRole): DepthChart {
  const from = findSpot(c, athleteId);
  if (from && from.team === team && from.role === role) return c;
  let next = normalize(c);
  let index = next.teams[team][role].indexOf('');
  if (index < 0) {
    index = next.teams[team][role].length;
    if (index >= MAX_SPOTS) return c;
    next = setCount(next, team, role, index + 1);
  }
  return placeAt(next, { team, role, index }, athleteId);
}

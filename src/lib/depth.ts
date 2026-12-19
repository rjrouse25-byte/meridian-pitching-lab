// The projected pitching depth chart. Every spot is placed by the coach; nothing here places anyone.
// Plain functions so the board can be tested without a screen.

export type DepthTeam = 'Varsity' | 'JV' | 'Freshman';
export type DepthRole = 'starters' | 'relievers';

export const DEPTH_TEAMS: DepthTeam[] = ['Varsity', 'JV', 'Freshman'];
export const DEPTH_ROLES: Array<[DepthRole, string, string]> = [
  ['starters', 'Starters', 'SP'],
  ['relievers', 'Relievers', 'RP'],
];
export const MAX_SPOTS = 12;

/** Each list is the spots in order. '' is an open spot. */
export type TeamSpots = Record<DepthRole, string[]>;

export interface DepthChart {
  id: string; // 'main'
  teams: Record<DepthTeam, TeamSpots>;
  updatedAt: string;
}

// Starting counts only. About 20 pitchers: 4 + 4 varsity, 3 + 3 JV, 3 + 3 freshman. The coach changes them.
const DEFAULT_COUNTS: Record<DepthTeam, [number, number]> = { Varsity: [4, 4], JV: [3, 3], Freshman: [3, 3] };

export function emptyChart(now = new Date().toISOString()): DepthChart {
  const teams = {} as Record<DepthTeam, TeamSpots>;
  for (const t of DEPTH_TEAMS) {
    const [s, r] = DEFAULT_COUNTS[t];
    teams[t] = { starters: Array(s).fill(''), relievers: Array(r).fill('') };
  }
  return { id: 'main', teams, updatedAt: now };
}

function copy(c: DepthChart): DepthChart {
  const teams = {} as Record<DepthTeam, TeamSpots>;
  for (const t of DEPTH_TEAMS) teams[t] = { starters: [...c.teams[t].starters], relievers: [...c.teams[t].relievers] };
  return { ...c, teams, updatedAt: new Date().toISOString() };
}

export interface Spot { team: DepthTeam; role: DepthRole; index: number }

export function findSpot(c: DepthChart, athleteId: string): Spot | null {
  if (!athleteId) return null;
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

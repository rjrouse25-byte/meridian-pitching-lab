// Weekly throwing survey. Players open a link, pick their name, tap the days they threw and add any outing
// pitched somewhere else. The server keeps only the player code, those dates and one pitch count: no pain or
// health answers. Reports land on the pitching coach's phone as throwing days and outings for game readiness.
import type { LabDB } from '../db';
import { boiseDate } from './bullpen';
import { findByCode } from './helper';
import { SYNC_PUBLIC_KEY, SYNC_URL, ensureTeamKey, pushRoster, teamKey } from './sync';

async function rpc<T>(fn: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${SYNC_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: SYNC_PUBLIC_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Survey request failed (${res.status})`);
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

// ---------------------------------------------------------------------------
// Pitching coach's phone

const SK = 'survey.key';

export function surveyKey(): string | null {
  return localStorage.getItem(SK);
}

/** The link to send players. Making a new one turns off the old one. */
export async function surveyLink(db: LabDB, base: string, fresh = false): Promise<string> {
  let k = surveyKey();
  if (!k || fresh) {
    const team = await ensureTeamKey();
    window.dispatchEvent(new Event('helper-sync-on'));
    k = await rpc<string>('make_survey_key', { team_key: team });
    if (!k || !/^[0-9a-f]{36}$/.test(k)) throw new Error('Could not make the survey link.');
    localStorage.setItem(SK, k);
  }
  await pushRoster(db); // players pick from the same first-name, last-initial list helpers use
  return `${base}#/survey?s=${k}`;
}

export interface ServerReport {
  id: string;
  code: string;
  days: string[];
  outing_date: string | null;
  outing_pitches: number | null;
  outing_kind: string | null;
  created_at: string;
}

/** Adds each new report once: a throwing day per date, plus the outing. Returns how many reports were new. */
export async function mirrorReports(db: LabDB, reports: ServerReport[]): Promise<{ added: number; unknown: string[] }> {
  const athletes = await db.athletes.toArray();
  let added = 0;
  const unknown: string[] = [];
  for (const r of reports) {
    const athleteId = findByCode(r.code, athletes);
    if (!athleteId) { unknown.push(r.code); continue; }
    const tag = `survey:${r.id}`;
    const seen = await db.otherThrows.where('athleteId').equals(athleteId).filter((o) => o.note.startsWith(tag)).count();
    if (seen) continue;
    const at = r.created_at;
    for (const d of new Set(r.days)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(d)) await db.otherThrows.add({ athleteId, date: d, kind: 'catch', count: 0, note: `${tag} Player survey`, at });
    }
    if (r.outing_date && r.outing_pitches) {
      await db.otherThrows.add({ athleteId, date: r.outing_date, kind: 'outing', count: r.outing_pitches, note: `${tag} ${r.outing_kind || 'Outing'} (player survey)`, at });
    }
    added++;
  }
  return { added, unknown };
}

export async function pullReports(db: LabDB): Promise<number> {
  const key = teamKey();
  if (!key || !surveyKey()) return 0;
  const today = boiseDate();
  const since = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10) - 14)).toISOString().slice(0, 10);
  const rows = await rpc<ServerReport[]>('pull_reports', { team_key: key, since });
  return (await mirrorReports(db, rows ?? [])).added;
}

// ---------------------------------------------------------------------------
// Player's phone

const PK = 'survey.player.key';

export function readSurveyLink(query: string): string | null {
  const s = new URLSearchParams(query).get('s');
  if (s && /^[0-9a-f]{36}$/.test(s)) localStorage.setItem(PK, s);
  return localStorage.getItem(PK);
}

export async function surveyRoster(key: string): Promise<Array<[string, string]>> {
  const r = await rpc<unknown>('survey_roster', { survey_key: key });
  if (!Array.isArray(r)) return [];
  return r.filter((x): x is [string, string] => Array.isArray(x) && typeof x[1] === 'string' && /^P-[0-9A-Z]{3}$/.test(x[0]));
}

export interface Report {
  code: string;
  days: string[];
  outing: { date: string; pitches: number; kind: string } | null;
}

export async function sendReport(key: string, id: string, r: Report): Promise<void> {
  await rpc('push_report', {
    survey_key: key,
    report_id: id,
    code: r.code,
    days: r.days,
    outing_date: r.outing?.date ?? null,
    outing_pitches: r.outing?.pitches ?? null,
    outing_kind: r.outing?.kind ?? null,
  });
}

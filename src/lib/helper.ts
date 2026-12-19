// Helper charting: another coach charts on their own phone with no roster and no health data,
// then sends the card to the pitching coach's phone as plain text. Player codes only, never names.
import type { LabDB } from '../db';
import type { Call, PitchRecord, PitchSession } from '../types';
import { BLANK_SETUP, BOX_LIMIT, CALLS, PITCH_TYPES, addConcern, emptyPlan, getSettings, playerCode, validMph } from './bullpen';

export interface HelperPitch {
  seq: number;
  type: string; // '' unknown
  call: Call;
  mph: number | null;
  start?: string; // 'Windup' or 'Stretch'
}

export interface HelperCard {
  id: string;
  code: string;
  date: string;
  effort: string;
  start: string;
  rubber: string;
  limit: number;
  pitches: HelperPitch[];
  stopped: boolean;
  note: string;
  done?: boolean;
  sentAt?: string;
  dirty?: boolean; // changed since the last automatic send
  version?: number;
}

const HEADER = 'MERIDIAN BULLPEN CARD v1';
const KEY = 'helper.cards';

export function loadCards(): HelperCard[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function saveCards(cards: HelperCard[]): void {
  localStorage.setItem(KEY, JSON.stringify(cards));
}

const clean = (s: string) => s.replace(/[|\n\r]/g, ' ').trim();

/** Plain text that survives Messages, AirDrop or copy and paste. */
export function encodeCard(c: HelperCard): string {
  const lines = [
    HEADER,
    `card|${c.id}|${clean(c.code)}|${c.date}|${clean(c.effort)}|${clean(c.start)}|${clean(c.rubber)}|${c.stopped ? 'stopped' : c.done ? 'done' : 'ok'}|${c.limit}`,
    ...c.pitches.map((p) => `${p.seq}|${p.type || '-'}|${p.call}|${p.mph ?? '-'}|${p.start || '-'}`),
  ];
  if (c.note.trim()) lines.push(`note|${clean(c.note)}`);
  lines.push('end');
  return lines.join('\n');
}

/** Reads one or more cards from pasted text. Throws with a plain message when something is off. */
export function decodeCards(text: string): HelperCard[] {
  const cards: HelperCard[] = [];
  let cur: HelperCard | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line === HEADER) continue;
    const parts = line.split('|').map((x) => x.trim());
    if (parts[0] === 'card') {
      const [, id, code, date, effort, start, rubber, status, limit] = parts;
      if (!id || !/^P-[0-9A-Z]{3}$/.test(code ?? '') || !/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) throw new Error('This card is missing its player code or date.');
      cur = { id, code, date, effort: effort ?? '', start: start ?? '', rubber: rubber ?? '', stopped: status === 'stopped', done: status === 'done', limit: Number(limit) || BOX_LIMIT, pitches: [], note: '' };
      cards.push(cur);
    } else if (parts[0] === 'note' && cur) {
      cur.note = parts.slice(1).join(' ');
    } else if (parts[0] === 'end') {
      cur = null;
    } else if (cur && /^\d+$/.test(parts[0])) {
      const seq = Number(parts[0]);
      const type = parts[1] === '-' ? '' : parts[1] ?? '';
      const call = parts[2] as Call;
      const mph = !parts[3] || parts[3] === '-' ? null : Number(parts[3]);
      if (seq < 1 || seq > BOX_LIMIT || !CALLS.includes(call) || !validMph(mph) || (type && !PITCH_TYPES.includes(type))) throw new Error(`Pitch ${seq} on ${cur.code} could not be read.`);
      if (cur.pitches.some((p) => p.seq === seq)) throw new Error(`Pitch ${seq} appears twice on ${cur.code}.`);
      const st = parts[4] === 'Windup' || parts[4] === 'Stretch' ? parts[4] : undefined;
      cur.pitches.push(st ? { seq, type, call, mph, start: st } : { seq, type, call, mph });
    }
  }
  if (!cards.length) throw new Error('No bullpen card found in that text.');
  return cards;
}

/** Turns a helper card into a session and pitch records for the athlete with that code. */
export function toRecords(card: HelperCard, athleteId: string): { session: PitchSession; pitches: PitchRecord[] } {
  const session: PitchSession = {
    id: `helper-${card.id}`, athleteId, date: card.date, groupId: null, lane: 0, radar: card.pitches.some((p) => p.mph !== null),
    ceiling: card.limit ?? getSettings().ceiling, setup: { ...BLANK_SETUP, effort: card.effort, start: card.start, rubber: card.rubber },
    planned: emptyPlan(), status: 'finished', stopped: card.stopped, source: 'helper', note: card.note ? `Helper note: ${card.note}` : 'Charted by a helper',
    startedAt: new Date().toISOString(), finishedAt: new Date().toISOString(),
  };
  const pitches = card.pitches.map((p) => ({
    id: `${session.id}:${p.seq}`, sessionId: session.id, athleteId, date: card.date, seq: p.seq, pitchType: p.type, call: p.call, mph: p.mph,
    ...(p.start ? { start: p.start } : (card.start === 'Windup' || card.start === 'Stretch' ? { start: card.start } : {})),
    source: 'paper' as const, at: new Date().toISOString(),
  }));
  return { session, pitches };
}

export function findByCode(code: string, athletes: Array<{ id: string }>): string | null {
  return athletes.find((a) => playerCode(a.id) === code)?.id ?? null;
}

/** Saves the session once; a stop on the helper's phone becomes a hold on the coach's phone. */
export async function ensureSession(db: LabDB, session: PitchSession): Promise<void> {
  await db.transaction('rw', [db.sessions, db.concerns], async () => {
    const existing = await db.sessions.get(session.id);
    if (!existing) {
      await db.sessions.add(session);
      if (session.stopped) await addConcern(db, { athleteId: session.athleteId, date: session.date, kind: 'stop', blocking: true, note: session.note, sessionId: session.id });
    } else if (session.stopped && !existing.stopped) {
      await db.sessions.update(session.id, { stopped: true });
      await addConcern(db, { athleteId: session.athleteId, date: session.date, kind: 'stop', blocking: true, note: session.note, sessionId: session.id });
    }
  });
}

/** Makes this phone match the helper's card exactly: adds, corrects and removes pitches. Returns true if anything changed. */
export async function mirrorCard(db: LabDB, card: HelperCard, athleteId: string): Promise<boolean> {
  const { session, pitches } = toRecords(card, athleteId);
  await ensureSession(db, session);
  let changed = false;
  await db.transaction('rw', [db.pitches, db.sessions], async () => {
    await db.sessions.update(session.id, { setup: session.setup, note: session.note, radar: session.radar });
    const saved = await db.pitches.where('sessionId').equals(session.id).toArray();
    const want = new Set(pitches.map((p) => p.id));
    for (const s of saved) {
      if (!want.has(s.id)) {
        await db.pitches.delete(s.id);
        changed = true;
      }
    }
    for (const p of pitches) {
      const s = saved.find((x) => x.id === p.id);
      if (!s || s.pitchType !== p.pitchType || s.call !== p.call || s.mph !== p.mph) {
        await db.pitches.put(s ? { ...p, at: s.at } : p);
        changed = true;
      }
    }
  });
  return changed;
}

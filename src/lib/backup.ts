import type { LabDB } from '../db';
import type { Athlete } from '../types';
import { withoutMissing } from './depth';

const FORMAT = 'meridian-pitching-lab-backup';
// Version 2 adds practice records, version 3 the depth chart, version 4 velocity capacity tests. Older backups still restore; newer tables start empty.
const VERSION = 4;

async function blobToDataUrl(b: Blob | null): Promise<string | null> {
  if (!b) return null;
  const buf = new Uint8Array(await b.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return `data:${b.type || 'application/octet-stream'};base64,${btoa(bin)}`;
}

function dataUrlToBlob(u: string | null): Blob | null {
  if (!u) return null;
  const m = /^data:([^;]*);base64,(.*)$/.exec(u);
  if (!m) return null;
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: m[1] });
}

export async function exportAll(db: LabDB): Promise<string> {
  const athletes = await db.athletes.toArray();
  const data = {
    format: FORMAT,
    version: VERSION,
    exportedAt: new Date().toISOString(),
    athletes: await Promise.all(
      athletes.map(async (a) => ({
        ...a,
        photo: await blobToDataUrl(a.photo),
        pronunciationAudio: await blobToDataUrl(a.pronunciationAudio),
      })),
    ),
    memory: await db.memory.toArray(),
    reviews: await db.reviews.toArray(),
    confusions: await db.confusions.toArray(),
    retention: await db.retention.toArray(),
    intakes: await db.intakes.toArray(),
    health: await db.health.toArray(),
    plans: await db.plans.toArray(),
    checkins: await db.checkins.toArray(),
    concerns: await db.concerns.toArray(),
    sessions: await db.sessions.toArray(),
    pitches: await db.pitches.toArray(),
    otherThrows: await db.otherThrows.toArray(),
    depth: await db.depth.toArray(),
    tests: await db.tests.toArray(),
  };
  return JSON.stringify(data);
}

/** Replaces everything on this device with the backup. */
export async function importAll(db: LabDB, json: string): Promise<{ athletes: number }> {
  const data = JSON.parse(json);
  if (data?.format !== FORMAT) throw new Error('This file is not a Meridian Pitching Lab backup.');
  if (data.version > VERSION) throw new Error('This backup comes from a newer version of the app.');
  const athletes: Athlete[] = (data.athletes ?? []).map((a: Athlete & { photo: string | null; pronunciationAudio: string | null }) => ({
    ...a,
    photo: dataUrlToBlob(a.photo as unknown as string | null),
    pronunciationAudio: dataUrlToBlob(a.pronunciationAudio as unknown as string | null),
  }));
  await db.transaction('rw', tables(db), async () => {
    await clearAll(db);
    await db.athletes.bulkAdd(athletes);
    await db.memory.bulkAdd(data.memory ?? []);
    await db.reviews.bulkAdd(data.reviews ?? []);
    await db.confusions.bulkAdd(data.confusions ?? []);
    await db.retention.bulkAdd(data.retention ?? []);
    await db.intakes.bulkAdd(data.intakes ?? []);
    await db.health.bulkAdd(data.health ?? []);
    await db.plans.bulkAdd(data.plans ?? []);
    await db.checkins.bulkAdd(data.checkins ?? []);
    await db.concerns.bulkAdd(data.concerns ?? []);
    await db.sessions.bulkAdd(data.sessions ?? []);
    await db.pitches.bulkAdd(data.pitches ?? []);
    await db.otherThrows.bulkAdd(data.otherThrows ?? []);
    await db.depth.bulkAdd(data.depth ?? []);
    await db.tests.bulkAdd(data.tests ?? []);
  });
  return { athletes: athletes.length };
}

function tables(db: LabDB) {
  return [db.athletes, db.memory, db.reviews, db.confusions, db.retention, db.intakes, db.health,
    db.plans, db.checkins, db.concerns, db.sessions, db.pitches, db.otherThrows, db.depth, db.tests];
}

export async function clearAll(db: LabDB): Promise<void> {
  await Promise.all(tables(db).map((t) => t.clear()));
}

/** Removes one athlete and everything linked to them. */
export async function deleteAthlete(db: LabDB, id: string): Promise<void> {
  await db.transaction('rw', tables(db), async () => {
    await db.athletes.delete(id);
    await db.plans.delete(id);
    await db.checkins.where('athleteId').equals(id).delete();
    await db.concerns.where('athleteId').equals(id).delete();
    await db.sessions.where('athleteId').equals(id).delete();
    await db.pitches.where('athleteId').equals(id).delete();
    await db.otherThrows.where('athleteId').equals(id).delete();
    await db.memory.where('athleteId').equals(id).delete();
    await db.reviews.where('athleteId').equals(id).delete();
    await db.confusions.where('a').equals(id).delete();
    await db.confusions.where('b').equals(id).delete();
    await db.intakes.where('athleteId').equals(id).delete();
    await db.health.where('athleteId').equals(id).delete();
    await db.tests.where('athleteId').equals(id).delete();
    const chart = await db.depth.get('main');
    if (chart) await db.depth.put(withoutMissing(chart, new Set((await db.athletes.toArray()).map((a) => a.id))));
  });
}

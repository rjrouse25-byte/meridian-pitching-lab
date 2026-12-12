import type { LabDB } from '../db';
import type { Athlete } from '../types';

const FORMAT = 'meridian-pitching-lab-backup';
const VERSION = 1;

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
  await db.transaction('rw', [db.athletes, db.memory, db.reviews, db.confusions, db.retention, db.intakes, db.health], async () => {
    await clearAll(db);
    await db.athletes.bulkAdd(athletes);
    await db.memory.bulkAdd(data.memory ?? []);
    await db.reviews.bulkAdd(data.reviews ?? []);
    await db.confusions.bulkAdd(data.confusions ?? []);
    await db.retention.bulkAdd(data.retention ?? []);
    await db.intakes.bulkAdd(data.intakes ?? []);
    await db.health.bulkAdd(data.health ?? []);
  });
  return { athletes: athletes.length };
}

export async function clearAll(db: LabDB): Promise<void> {
  await Promise.all([
    db.athletes.clear(),
    db.memory.clear(),
    db.reviews.clear(),
    db.confusions.clear(),
    db.retention.clear(),
    db.intakes.clear(),
    db.health.clear(),
  ]);
}

/** Removes one athlete and everything linked to them. */
export async function deleteAthlete(db: LabDB, id: string): Promise<void> {
  await db.transaction('rw', [db.athletes, db.memory, db.reviews, db.confusions, db.intakes, db.health], async () => {
    await db.athletes.delete(id);
    await db.memory.where('athleteId').equals(id).delete();
    await db.reviews.where('athleteId').equals(id).delete();
    await db.confusions.where('a').equals(id).delete();
    await db.confusions.where('b').equals(id).delete();
    await db.intakes.where('athleteId').equals(id).delete();
    await db.health.where('athleteId').equals(id).delete();
  });
}

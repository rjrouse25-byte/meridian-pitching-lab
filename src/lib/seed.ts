import type { LabDB } from '../db';
import type { Athlete, Hand, Level } from '../types';
import { avatarSvg } from './avatars';
import { deleteAthlete } from './backup';

// Fictional athletes for development and demos. None of these are real people.
const PEOPLE: Array<[string, string, string, Level, Hand, string, number]> = [
  ['Mason', 'Brooks', '', 'Varsity', 'R', '12', 2027],
  ['Jack', 'Thornton', '', 'Varsity', 'L', '21', 2027],
  ['Jackson', 'Reyes', 'Jax', 'JV', 'R', '7', 2028],
  ['Caleb', 'Whitaker', '', 'Varsity', 'R', '33', 2028],
  ['Diego', 'Ramirez', '', 'JV', 'R', '15', 2029],
  ['Ethan', 'Cho', '', 'Freshman', 'L', '4', 2030],
  ['Owen', 'Fischer', '', 'Varsity', 'R', '18', 2027],
  ['Luke', 'Hartley', '', 'JV', 'R', '9', 2029],
  ['Mateo', 'Silva', '', 'Freshman', 'R', '27', 2030],
  ['Tyler', 'Banks', 'Ty', 'Varsity', 'R', '30', 2028],
  ['Noah', 'Kimura', '', 'Freshman', 'R', '11', 2030],
  ['Grayson', 'Hale', '', 'JV', 'L', '24', 2029],
];

export async function seedFictional(db: LabDB): Promise<number> {
  const now = new Date().toISOString();
  const existing = await db.athletes.toArray();
  const have = new Set(existing.map((a) => `${a.firstName}|${a.lastName}`));
  const rows: Athlete[] = PEOPLE.filter(([f, l]) => !have.has(`${f}|${l}`)).map(([f, l, pref, level, hand, jersey, grad], i) => ({
    id: `demo-${f.toLowerCase()}-${l.toLowerCase()}`,
    firstName: f,
    lastName: l,
    preferredName: pref,
    pronunciation: '',
    birthDate: '',
    gradYear: grad,
    level,
    jersey,
    throws: hand,
    positions: i % 3 === 0 ? ['P', 'OF'] : i % 3 === 1 ? ['P'] : ['P', 'IF'],
    photo: new Blob([avatarSvg(i)], { type: 'image/svg+xml' }),
    pronunciationAudio: null,
    faceCue: '',
    mnemonic: '',
    fictional: true,
    archived: false,
    createdAt: now,
    updatedAt: now,
  }));
  await db.athletes.bulkAdd(rows);
  return rows.length;
}

export async function removeFictional(db: LabDB): Promise<number> {
  const ids = (await db.athletes.toArray()).filter((a) => a.fictional).map((a) => a.id);
  for (const id of ids) await deleteAthlete(db, id);
  return ids.length;
}

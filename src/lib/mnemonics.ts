import { normalize } from './names';
import { CHUNKS, FIRST_NAMES, LAST_NAMES } from './aidData';

// Memory aids are written on the device from the name alone. Nothing is sent anywhere,
// and the photo is never analyzed. The coach can edit any aid.

function parse(block: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const line of block.split('\n')) {
    const i = line.indexOf('=');
    if (i < 0) continue;
    const k = normalize(line.slice(0, i));
    const v = line.slice(i + 1).trim();
    if (k && v && !m.has(k)) m.set(k, v);
  }
  return m;
}

const FIRST = parse(FIRST_NAMES);
const LAST = parse(LAST_NAMES);
const CHUNK = parse(CHUNKS);
const ANY = new Map([...LAST, ...FIRST]);

export type AidSource = 'list' | 'starts-like' | 'sound';

export interface NameImage {
  part: string; // the name or name part, as typed
  image: string;
  source: AidSource;
  key?: string; // the listed word or sound the name starts like
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** All picture ideas for one name, best first. */
export function imagesFor(name: string, prefer: 'first' | 'last'): NameImage[] {
  const out: NameImage[] = [];
  const seen = new Set<string>();
  const add = (x: NameImage) => {
    if (!seen.has(x.image)) {
      seen.add(x.image);
      out.push(x);
    }
  };
  for (const raw of name.split(/[\s-]+/).filter(Boolean)) {
    const n = normalize(raw);
    if (!n) continue;
    const main = prefer === 'first' ? FIRST : LAST;
    const other = prefer === 'first' ? LAST : FIRST;
    const direct = main.get(n) ?? other.get(n);
    if (direct) add({ part: cap(raw), image: direct, source: 'list' });
    // Longest listed name the name starts with (Thornton starts like thorn, Kimball like kim).
    const starts = [...ANY.keys()]
      .filter((k) => k.length >= 3 && k !== n && n.startsWith(k))
      .sort((a, b) => b.length - a.length);
    for (const k of starts.slice(0, 2)) add({ part: cap(raw), image: ANY.get(k)!, source: 'starts-like', key: cap(k) });
    // Opening sound, as a last resort.
    const chunk = [3, 2, 1].map((len) => n.slice(0, len)).find((c) => CHUNK.has(c));
    if (chunk) add({ part: cap(raw), image: CHUNK.get(chunk)!, source: 'sound', key: cap(chunk) });
  }
  return out;
}

export interface Aid {
  first: NameImage | null;
  last: NameImage | null;
  text: string;
}

function describe(x: NameImage): string {
  return x.source === 'list' ? `${x.part} = ${x.image}` : `${x.part} starts like ${x.key}: ${x.image}`;
}

/**
 * Builds memory aid options for a player, best first. Each one pairs a picture for the
 * first name with a picture for the last name, so the coach can picture both together.
 */
export function buildAids(firstName: string, lastName: string, max = 6): Aid[] {
  const fs = imagesFor(firstName, 'first');
  const ls = imagesFor(lastName, 'last');
  const out: Aid[] = [];
  const firsts: Array<NameImage | null> = fs.length ? fs : [null];
  const lasts: Array<NameImage | null> = ls.length ? ls : [null];
  // Walk the pairs so early options use the best picture for each name.
  for (let step = 0; out.length < max && step < firsts.length + lasts.length; step++) {
    for (let i = 0; i <= step && out.length < max; i++) {
      const f = firsts[i];
      const l = lasts[step - i];
      if (f === undefined || l === undefined) continue;
      out.push({ first: f, last: l, text: aidText(f, l) });
    }
  }
  return out;
}

function aidText(f: NameImage | null, l: NameImage | null): string {
  const parts = [f && describe(f), l && describe(l)].filter(Boolean) as string[];
  if (!parts.length) return '';
  const plain = (t: string) => t.replace(/\s*\([^)]*\)/g, '');
  const picture = f && l ? ` Picture ${plain(f.image)} with ${plain(l.image)}.` : '';
  return `${parts.join('. ')}.${picture}`;
}

/** The aid to show: the coach's own text when there is one, otherwise the best automatic one. */
export function aidFor(a: { firstName: string; lastName: string; preferredName?: string; mnemonic: string }): string {
  if (a.mnemonic.trim()) return a.mnemonic.trim();
  return buildAids(a.preferredName || a.firstName, a.lastName, 1)[0]?.text ?? '';
}

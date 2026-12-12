import type { Athlete } from '../types';

export function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

export type DuplicateResult =
  | { kind: 'none' }
  | { kind: 'exact'; athlete: Athlete } // same name and birth date: blocked
  | { kind: 'possible'; athlete: Athlete }; // same name, birth date missing or different: confirm

type NameFields = Pick<Athlete, 'firstName' | 'lastName' | 'birthDate'> & { id?: string };

export function findDuplicate(candidate: NameFields, existing: Athlete[]): DuplicateResult {
  const f = normalize(candidate.firstName);
  const l = normalize(candidate.lastName);
  let possible: Athlete | null = null;
  for (const a of existing) {
    if (candidate.id && a.id === candidate.id) continue;
    if (normalize(a.firstName) !== f || normalize(a.lastName) !== l) continue;
    if (candidate.birthDate && a.birthDate && candidate.birthDate === a.birthDate) {
      return { kind: 'exact', athlete: a };
    }
    possible = possible ?? a;
  }
  return possible ? { kind: 'possible', athlete: possible } : { kind: 'none' };
}

function nameForms(a: Athlete): string[] {
  const forms = [normalize(a.firstName), normalize(a.preferredName), normalize(a.firstName + a.lastName)];
  if (a.preferredName) forms.push(normalize(a.preferredName + a.lastName));
  return forms.filter(Boolean);
}

function formMatches(input: string, forms: string[]): boolean {
  return forms.some((f) => f === input || (f.length >= 5 && levenshtein(f, input) <= 1));
}

/**
 * Checks a typed or spoken answer to "who is this?".
 * Accepts first name, preferred name or full name, with one typo allowed on names of five letters or more.
 * If the answer is exactly another athlete's name, that athlete is returned so the mix-up can be logged.
 */
export function checkAnswer(
  rawInput: string,
  target: Athlete,
  all: Athlete[],
): { correct: boolean; confusedWith: Athlete | null } {
  const input = normalize(rawInput);
  if (!input) return { correct: false, confusedWith: null };
  // An exact match to someone else beats a fuzzy match to the target (Jack versus Jackson).
  const exactOther = all.find((a) => a.id !== target.id && nameForms(a).includes(input));
  const exactTarget = nameForms(target).includes(input);
  if (exactTarget) return { correct: true, confusedWith: null };
  if (exactOther) return { correct: false, confusedWith: exactOther };
  if (formMatches(input, nameForms(target))) return { correct: true, confusedWith: null };
  return { correct: false, confusedWith: null };
}

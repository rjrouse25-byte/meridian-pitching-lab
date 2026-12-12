// Grade is what the coach enters. The graduating year is worked out from it and stored,
// so the grade moves up on its own each August.

export const GRADES: Array<[number, string]> = [
  [9, 'Freshman'],
  [10, 'Sophomore'],
  [11, 'Junior'],
  [12, 'Senior'],
];

/** The calendar year in which the current school year ends. School years start in August. */
export function schoolYearEnd(now: Date = new Date()): number {
  return now.getMonth() >= 7 ? now.getFullYear() + 1 : now.getFullYear();
}

export function gradYearFromGrade(grade: number, now: Date = new Date()): number {
  return schoolYearEnd(now) + (12 - grade);
}

export function gradeFromGradYear(gradYear: number | null, now: Date = new Date()): number | null {
  if (!gradYear) return null;
  return 12 - (gradYear - schoolYearEnd(now));
}

/** Freshman, Sophomore, Junior, Senior, or a plain note when outside high school years. */
export function gradeLabel(gradYear: number | null, now: Date = new Date()): string {
  const g = gradeFromGradYear(gradYear, now);
  if (g === null) return '';
  const hit = GRADES.find(([n]) => n === g);
  if (hit) return hit[1];
  return g > 12 ? 'Graduated' : `Grade ${g}`;
}

/** Reads a questionnaire answer such as "Junior", "11", "11th" or "2028" and returns a graduating year. */
export function parseGradeAnswer(raw: string, now: Date = new Date()): number | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  const year = s.match(/\b(20\d\d)\b/);
  if (year) return Number(year[1]);
  const words: Record<string, number> = { fresh: 9, soph: 10, junior: 11, senior: 12 };
  for (const [w, g] of Object.entries(words)) if (s.includes(w)) return gradYearFromGrade(g, now);
  const num = s.match(/\b(9|10|11|12)(st|nd|rd|th)?\b/);
  if (num) return gradYearFromGrade(Number(num[1]), now);
  return null;
}

import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { db } from '../src/db';
import { clearAll, exportAll, importAll } from '../src/lib/backup';
import { seedFictional } from '../src/lib/seed';
import { gradYearFromGrade, parseGradeAnswer } from '../src/lib/grade';
import { FIELDS } from '../src/lib/intake';

async function go(path: string) {
  await act(async () => {
    window.location.hash = path;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

beforeEach(async () => {
  await clearAll(db);
  window.location.hash = '#/roster';
});
afterEach(() => cleanup());

describe('roster', () => {
  it('shows the fictional roster and filters it', async () => {
    await seedFictional(db);
    render(<App />);
    expect(await screen.findByText('12 of 12')).toBeTruthy();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Search roster'), 'jack');
    expect(await screen.findByText('2 of 12')).toBeTruthy(); // Jack Thornton and Jackson (Jax) Reyes
    await user.clear(screen.getByLabelText('Search roster'));
    await user.click(screen.getByRole('button', { name: 'Freshman' }));
    expect(await screen.findByText('3 of 12')).toBeTruthy();
  });

  it('adds a player with a grade and an automatic memory aid', async () => {
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add player' }));
    await user.type(await screen.findByLabelText('First name'), 'Riley');
    await user.type(screen.getByLabelText('Last name'), 'Stone');
    await user.selectOptions(screen.getByLabelText('Grade'), 'Junior');
    const aid = screen.getByLabelText('Memory aid') as HTMLTextAreaElement;
    expect(aid.value).toContain('Stone = a smooth stone');
    await user.click(screen.getByRole('button', { name: 'Another idea' }));
    expect((screen.getByLabelText('Memory aid') as HTMLTextAreaElement).value).not.toBe('');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('1 of 1')).toBeTruthy();
    expect(document.querySelector('.card-meta')!.textContent).toContain('Junior');
    const saved = (await db.athletes.toArray())[0];
    expect(saved.gradYear).toBe(gradYearFromGrade(11));
    expect(saved.mnemonic).not.toBe('');
  });

  it('asks for a confirmation before adding a second player with the same name', async () => {
    await db.athletes.add({ id: 'a1', firstName: 'Sam', lastName: 'Lee', preferredName: '', pronunciation: '', birthDate: '', gradYear: null, level: '', jersey: '', throws: '', positions: [], photo: null, pronunciationAudio: null, faceCue: '', mnemonic: '', fictional: true, archived: false, createdAt: '', updatedAt: '' });
    render(<App />);
    await go('/athlete/new');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('First name'), 'Sam');
    await user.type(screen.getByLabelText('Last name'), 'Lee');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findByRole('alert')).textContent).toContain('press Save again');
    expect(await db.athletes.count()).toBe(1);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect(await db.athletes.count()).toBe(2));
  });
});

describe('memory trainer', () => {
  it('learns new athletes, scores a typed answer and schedules reviews', async () => {
    await seedFictional(db);
    render(<App />);
    await go('/train');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Learn 5 new players/ }));
    // Study screen shows the name, then the test asks for it.
    const heading = await screen.findByRole('heading', { level: 1 });
    const name = heading.textContent!;
    await user.click(screen.getByRole('button', { name: 'Test me' }));
    await user.type(await screen.findByLabelText('His name'), name.split(' ')[0]);
    await user.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('Correct')).toBeTruthy();
    expect(await db.memory.count()).toBe(2);
    expect((await db.reviews.toArray())[0]).toMatchObject({ correct: true, mode: 'learn' });

    // A wrong answer that is another athlete's name is logged as a mix-up.
    await user.click(screen.getByRole('button', { name: 'Next' }));
    const heading2 = await screen.findByRole('heading', { level: 1 });
    const other = (await db.athletes.toArray()).find((a) => !heading2.textContent!.startsWith(a.preferredName || a.firstName))!;
    await user.click(screen.getByRole('button', { name: 'Test me' }));
    await user.type(await screen.findByLabelText('His name'), `${other.firstName} ${other.lastName}`);
    await user.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('Not quite')).toBeTruthy();
    expect(await db.confusions.count()).toBe(1);
  });
});

function csv(rows: Record<string, string>[]): string {
  const headers = FIELDS.map((f) => f.question);
  const esc = (v: string) => `"${(v ?? '').replace(/"/g, '""')}"`;
  return [headers.map(esc).join(','), ...rows.map((r) => headers.map((h) => esc(r[h] ?? '')).join(','))].join('\n');
}
const Q = (id: string) => FIELDS.find((f) => f.id === id)!.question;

describe('throwing-history import', () => {
  it('imports responses, keeps health separate, proposes stages and records approval', async () => {
    await seedFictional(db);
    render(<App />);
    await go('/intake');
    const user = userEvent.setup();
    const data = csv([
      { [Q('timestamp')]: '12/12/2026 9:00', [Q('fullName')]: 'Mason Brooks', [Q('lastThrow')]: 'Within 2 weeks', [Q('longestBreak')]: '2 to 3 months', [Q('daysPerWeek')]: '3 to 4', [Q('bullpens')]: '3 to 5', [Q('lastMound')]: 'Within 2 weeks', [Q('armFeel')]: 'Normal', [Q('restriction')]: 'None' },
      { [Q('timestamp')]: '12/12/2026 9:05', [Q('fullName')]: 'Riley Newman', [Q('grade')]: 'Sophomore', [Q('throwingHand')]: 'Left', [Q('lastThrow')]: 'Within 2 weeks', [Q('longestBreak')]: '2 to 3 months', [Q('armFeel')]: 'Painful', [Q('painWhere')]: 'Elbow' },
    ]);
    const file = new File([data], 'responses.csv', { type: 'text/csv' });
    await screen.findByText('Import responses');
    const input = document.querySelector('input[type=file]') as HTMLInputElement;
    await user.upload(input, file);
    expect(await screen.findByText('Check the columns')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Import 2' }));
    expect(await screen.findByText('Imported 2 responses.')).toBeTruthy();

    const intakes = await db.intakes.toArray();
    expect(intakes).toHaveLength(2);
    const mason = intakes.find((r) => r.matchName === 'Mason Brooks')!;
    expect(mason.athleteId).toBe('demo-mason-brooks');
    expect(mason.proposal.stage).toBe(5);
    expect(mason.fields.armFeel).toBeUndefined();
    const riley = intakes.find((r) => r.matchName === 'Riley Newman')!;
    expect(riley.proposal.hold).toBe(true);
    const newAthlete = await db.athletes.get(riley.athleteId!);
    expect(newAthlete).toMatchObject({ firstName: 'Riley', lastName: 'Newman', throws: 'L' });
    expect(newAthlete?.gradYear).toBe(parseGradeAnswer('Sophomore'));
    const health = await db.health.where('athleteId').equals(riley.athleteId!).first();
    expect(health?.answers.painWhere).toBe('Elbow');

    // Approve Mason's proposal.
    const card = screen.getAllByText('Mason Brooks').map((e) => e.closest('section.intake')).find(Boolean) as HTMLElement;
    await user.click(within(card).getByRole('button', { name: 'Approve' }));
    await waitFor(async () => expect((await db.intakes.get(mason.id!))?.status).toBe('approved'));
    expect((await db.intakes.get(mason.id!))?.approvedStage).toBe(5);

    // Importing the same file again adds nothing.
    await screen.findByText('Import responses');
    await user.upload(document.querySelector('input[type=file]') as HTMLInputElement, file);
    expect(await screen.findByRole('button', { name: 'Import 0' })).toBeTruthy();
  });
});

describe('backup', () => {
  it('round-trips athletes, photos and progress', async () => {
    await seedFictional(db);
    await db.reviews.add({ cardId: 'x', athleteId: 'demo-mason-brooks', direction: 'f2n', at: '2026-12-12', correct: true, responseMs: 1500, rating: 3, answeredAthleteId: null, mode: 'daily' });
    const json = await exportAll(db);
    await clearAll(db);
    expect(await db.athletes.count()).toBe(0);
    const r = await importAll(db, json);
    expect(r.athletes).toBe(12);
    const mason = await db.athletes.get('demo-mason-brooks');
    expect(mason?.photo?.type).toBe('image/svg+xml');
    expect((await mason!.photo!.text()).startsWith('<svg')).toBe(true);
    expect(await db.reviews.count()).toBe(1);
    await expect(importAll(db, '{"format":"other"}')).rejects.toThrow('not a Meridian Pitching Lab backup');
  });
});

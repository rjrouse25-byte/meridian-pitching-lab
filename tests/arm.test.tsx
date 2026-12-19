import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { byDay, flagsFor, shiftDay } from '../src/lib/armFlags';
import { loginEmail, localDay } from '../src/lib/cloud';
import { PlanFlow } from '../src/plan/PlanPage';

afterEach(() => cleanup());

const row = (day: string, feel: 'good' | 'tired' | 'sore' | 'pain', at: string, location: string | null = null) => ({ day, feel, location, created_at: `${day}T${at}:00Z` });

describe('arm answer rules', () => {
  it('keeps the worst answer of a day, so a later Good never hides a Pain', () => {
    const d = byDay([row('2026-12-18', 'pain', '15:00', 'elbow'), row('2026-12-18', 'good', '15:05')]);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ feel: 'pain', location: 'elbow', changed: true });
  });

  it('flags any Pain in the last 7 days for the athletic trainer', () => {
    const f = flagsFor(byDay([row('2026-12-15', 'pain', '10:00', 'shoulder')]), '2026-12-19');
    expect(f.map((x) => x.kind)).toEqual(['pain']);
    expect(f[0].text).toMatch(/shoulder/);
    expect(flagsFor(byDay([row('2026-12-01', 'pain', '10:00')]), '2026-12-19')).toEqual([]);
  });

  it('flags Sore on two check-ins in a row, not two days apart with a Good between', () => {
    expect(flagsFor(byDay([row('2026-12-16', 'sore', '10:00'), row('2026-12-19', 'sore', '10:00')]), '2026-12-19').map((x) => x.kind)).toEqual(['sore-twice']);
    expect(flagsFor(byDay([row('2026-12-16', 'sore', '10:00'), row('2026-12-17', 'good', '10:00'), row('2026-12-19', 'sore', '10:00')]), '2026-12-19')).toEqual([]);
  });

  it('works out days and login addresses plainly', () => {
    expect(shiftDay('2026-03-01', -1)).toBe('2026-02-28');
    expect(localDay(new Date(2026, 11, 19, 23, 30))).toBe('2026-12-19');
    expect(loginEmail(' JakeM ')).toBe('jakem@accounts.meridian-pitching-lab.app');
    expect(loginEmail('Coach@Example.com')).toBe('coach@example.com');
  });
});

describe('signed-in check-in', () => {
  let saved: unknown[];
  beforeEach(() => { saved = []; });

  it('asks where for Sore, saves the answer once, and shows the plan', async () => {
    const user = userEvent.setup();
    render(<PlanFlow askWhere onDone={async (...a) => { saved.push(a); }} savedNote="Saved." />);
    await user.click(screen.getByRole('button', { name: /^Sore/ }));
    await user.click(screen.getByRole('button', { name: 'Elbow' }));
    await user.click(screen.getByRole('button', { name: /^Throwing day/ }));
    await waitFor(() => expect(screen.getByText('Saved.')).toBeTruthy());
    expect(saved).toEqual([['sore', 'elbow', 'throw']]);
    expect(screen.getByText('No hard throwing today.')).toBeTruthy();
  });

  it('Pain saves with no day and still shows stop if saving fails', async () => {
    const user = userEvent.setup();
    const onDone = vi.fn().mockRejectedValue(new Error('offline'));
    render(<PlanFlow askWhere onDone={onDone} />);
    await user.click(screen.getByRole('button', { name: /^Pain/ }));
    await user.click(screen.getByRole('button', { name: 'Not sure' }));
    expect(onDone).toHaveBeenCalledWith('pain', 'not_sure', null);
    expect(await screen.findByText(/didn.t save/)).toBeTruthy();
    expect(screen.getByText(/Stop\. No throwing/)).toBeTruthy();
  });

  it('does not ask where when Good', async () => {
    const user = userEvent.setup();
    render(<PlanFlow askWhere onDone={async () => {}} />);
    await user.click(screen.getByRole('button', { name: /^Good/ }));
    expect(screen.queryByText('Where?')).toBeNull();
    expect(screen.getByText('What kind of day is it?')).toBeTruthy();
  });
});

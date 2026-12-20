import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { DAYS, FEELS, PAIN_PLAN, feelFromCheckIn, planFor } from '../src/plan/plans';
import { PlanFlow } from '../src/plan/PlanPage';

afterEach(() => cleanup());

const allText = (p: ReturnType<typeof planFor>) =>
  JSON.stringify(p);

describe('arm plan content', () => {
  it('has a plan for every arm feel and every kind of day', () => {
    for (const f of FEELS) for (const d of DAYS) {
      const p = planFor(f.id, d.id)!;
      expect(p.headline.length).toBeGreaterThan(0);
    }
  });

  it('pain gives no exercises on any day, and says stop and tell the trainer', () => {
    for (const d of [...DAYS.map((x) => x.id), null]) {
      const p = planFor('pain', d)!;
      expect(p).toBe(PAIN_PLAN);
      expect(p.blocks.flatMap((b) => b.items)).toHaveLength(0);
    }
    expect(PAIN_PLAN.headline).toMatch(/^Stop/);
    expect(PAIN_PLAN.say.join(' ')).toMatch(/athletic trainer/);
  });

  it('sore never uses bands, dumbbell shoulder work or hard throwing', () => {
    for (const d of DAYS) {
      const items = planFor('sore', d.id)!.blocks.flatMap((b) => b.items);
      expect(items.some((x) => x.band)).toBe(false);
      expect(items.map((x) => x.id)).not.toContain('sideLyingEr');
      expect(items.map((x) => x.id)).not.toContain('proneYT');
      expect(items.map((x) => x.id)).not.toContain('catchPlay');
    }
  });

  it('tired never adds dumbbell shoulder work and limits throwing to catch play', () => {
    const lift = planFor('tired', 'lift')!.blocks.flatMap((b) => b.items).map((x) => x.id);
    expect(lift).not.toContain('sideLyingEr');
    expect(planFor('tired', 'throw')!.headline).toMatch(/Catch play only/);
  });

  it('every exercise has a dose, arm strength uses the Thrower\u2019s Ten 2 x 10, and no em dashes', () => {
    for (const f of FEELS) for (const d of DAYS) {
      const p = planFor(f.id, d.id)!;
      expect(p.blocks.flatMap((b) => b.items).every((x) => !!x.dose)).toBe(true);
      for (const x of p.blocks.flatMap((b) => b.items)) if (['sideLyingEr', 'scaption', 'proneRowEr', 'd2Diagonal'].includes(x.id)) expect(x.dose).toBe('2 x 10');
      expect(allText(p)).not.toContain('\u2014');
    }
  });
});

describe('arm plan flow', () => {
  it('Good on a throwing day gives the warm-up, throwing and after-throwing routine', async () => {
    const user = userEvent.setup();
    render(<PlanFlow />);
    await user.click(screen.getByRole('button', { name: /^Good/ }));
    await user.click(screen.getByRole('button', { name: /^Throwing day/ }));
    expect(screen.getByText('Warm-up')).toBeTruthy();
    expect(screen.getByText('Throwing warm-up')).toBeTruthy();
    expect(screen.getByText('After throwing')).toBeTruthy();
    expect(screen.getByText('Band internal and external rotation')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Start over' }));
    expect(screen.getByText('How does your arm feel today?')).toBeTruthy();
  });

  it('Pain goes straight to stop, with no day question and no exercises', async () => {
    const user = userEvent.setup();
    render(<PlanFlow />);
    await user.click(screen.getByRole('button', { name: /^Pain/ }));
    expect(screen.queryByText('What kind of day is it?')).toBeNull();
    expect(screen.getByText(/Stop\. No throwing/)).toBeTruthy();
    expect(document.querySelector('.ex-list')).toBeNull();
  });

  it('Sore on a lifting day gives mobility and lower body only', async () => {
    const user = userEvent.setup();
    render(<PlanFlow />);
    await user.click(screen.getByRole('button', { name: /^Sore/ }));
    await user.click(screen.getByRole('button', { name: /^Lifting day/ }));
    expect(screen.getByText('Open books')).toBeTruthy();
    expect(screen.queryByText('Band external rotation')).toBeNull();
  });

  it('maps a check-in to arm care: pain always stops, higher numbers get lighter work', () => {
    expect(feelFromCheckIn(0, '')).toBe('good');
    expect(feelFromCheckIn(2, '')).toBe('good');
    expect(feelFromCheckIn(3, '')).toBe('tired');
    expect(feelFromCheckIn(5, '')).toBe('sore');
    expect(feelFromCheckIn(10, '')).toBe('sore');
    expect(feelFromCheckIn(0, 'pain')).toBe('pain');
    expect(feelFromCheckIn(null, 'restriction')).toBe('pain');
  });
});

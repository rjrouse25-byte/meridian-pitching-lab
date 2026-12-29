import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { EX, PLANS_BY_FEEL, PAIN_PLAN } from '../src/plan/plans';
import { planForRole, type Role } from '../src/plan/cycle';
import { ExerciseFigure, FIGURES } from '../src/plan/figures';

const roles: Role[] = ['bullpen', 'recover', 'strength', 'prep', 'off'];

describe('exercise pictures', () => {
  it('every exercise in every plan has a moving picture', () => {
    const ids = new Set<string>(Object.keys(EX));
    for (const byDay of Object.values(PLANS_BY_FEEL)) for (const plan of Object.values(byDay)) for (const b of plan.blocks) b.items.forEach((x) => ids.add(x.id));
    for (const feel of ['good', 'tired', 'sore'] as const) for (const r of roles) planForRole(feel, r).blocks.forEach((b) => b.items.forEach((x) => ids.add(x.id)));
    PAIN_PLAN.blocks.forEach((b) => b.items.forEach((x) => ids.add(x.id)));
    const missing = [...ids].filter((id) => !FIGURES[id]);
    expect(missing).toEqual([]);
  });

  it('draws an animated figure with a plain description', () => {
    const { container } = render(<ExerciseFigure id="bandIrEr" />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('aria-label')).toMatch(/elbow pinned/i);
    expect(container.querySelectorAll('animate').length).toBeGreaterThan(0);
  });

  it('shows nothing for an unknown exercise', () => {
    const { container } = render(<ExerciseFigure id="nope" />);
    expect(container.innerHTML).toBe('');
  });
});

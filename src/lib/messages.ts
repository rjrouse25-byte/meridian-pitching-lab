// Writes each player's GameChanger message from what the coach recorded on this phone.
// Plain rules, no AI. The coach reads, edits and sends every message himself.
import type { Summary } from './bullpen';
import type { ArmFeel } from '../types';

export interface MessageInput {
  firstName: string;
  armFeel: ArmFeel; // from the day's check-in; '' when not asked
  /** Pain, a restriction, or any blocking concern still open. Overrides everything else. */
  stop: boolean;
  bullpen: Summary | null; // the day's cards pooled; null when he didn't throw a bullpen
  focus: string[]; // the coach's one or two priorities for him
  planLink: string | null; // the daily arm plan page, only once the routine is approved
}

/** "Tired or tight" etc. in the player's words. */
const FEEL_WORDS: Partial<Record<ArmFeel, string>> = { tired: 'tired or tight', sore: 'sore' };

export function composeMessage(m: MessageInput): string {
  const name = m.firstName.trim();
  if (m.stop) {
    return [
      `Hi ${name}, thanks for telling us about your arm today.`,
      'No throwing and no arm exercises until the athletic trainer clears you. Please check in with the trainer before our next practice.',
      'Telling us never costs you your spot.',
    ].join('\n\n');
  }

  const parts: string[] = [`Hi ${name}, good work today.`];

  const b = m.bullpen;
  if (b && b.thrown > 0) {
    const lines = [`Bullpen: ${b.thrown} pitch${b.thrown === 1 ? '' : 'es'}.`];
    if (b.scored > 0) lines.push(`On target ${b.targets} of ${b.scored}, in the zone ${b.zone} of ${b.scored}.`);
    if (b.reads > 0 && b.highMph !== null && b.meanMph !== null) {
      lines.push(b.reads === 1 ? `Radar: ${Math.round(b.highMph)} mph on 1 pitch.` : `Radar: top ${Math.round(b.highMph)}, average ${Math.round(b.meanMph)} mph over ${b.reads} pitches.`);
    }
    parts.push(lines.join(' '));
  }

  const focus = m.focus.map((f) => f.trim()).filter(Boolean).slice(0, 2);
  if (focus.length === 1) parts.push(`Focus this week: ${focus[0]}`);
  if (focus.length === 2) parts.push(`Focus this week:\n1. ${focus[0]}\n2. ${focus[1]}`);

  const feel = FEEL_WORDS[m.armFeel];
  if (feel) {
    parts.push(m.armFeel === 'sore'
      ? `Your arm was ${feel} today, so take it easy and tell me how it feels at the next practice. If it is still sore, see the athletic trainer before you throw.`
      : `Your arm was ${feel} today, so take it easy and tell me how it feels at the next practice.`);
  }

  if (m.planLink) parts.push(`Your daily arm care, based on how your arm feels: ${m.planLink}`);
  return parts.join('\n\n');
}

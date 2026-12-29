// Players' own logs and drills on the server: throwing, arm care done, assigned drills and what he records for them.
// The same calls serve the player's phone (his own rows) and the coach view (the team's rows); row-level security decides.
import type { SupabaseClient } from '@supabase/supabase-js';
import { must } from './playerApp';

export type ThrowKind = 'catch' | 'long_toss' | 'flat' | 'bullpen' | 'game' | 'other';
export const THROW_KINDS: Array<{ id: ThrowKind; label: string }> = [
  { id: 'catch', label: 'Catch play' },
  { id: 'long_toss', label: 'Long toss' },
  { id: 'flat', label: 'Flat ground' },
  { id: 'bullpen', label: 'Bullpen' },
  { id: 'game', label: 'Game' },
  { id: 'other', label: 'Other' },
];
export const throwLabel = (k: string) => THROW_KINDS.find((x) => x.id === k)?.label ?? k;

export interface ThrowLog { id: string; player_id: string; day: string; kind: ThrowKind; throws: number | null; minutes: number | null; effort: number | null; note: string; created_at: string }
export type ArmCareDone = 'all' | 'some' | 'none';
export interface ArmCareLog { player_id: string; day: string; role: string; done: ArmCareDone; updated_at: string }
export interface Drill { id: string; player_id: string; name: string; how: string; measure: string; unit: string; higher_better: boolean; active: boolean; created_at: string }
export interface DrillLog { id: string; drill_id: string; player_id: string; day: string; value: number | null; note: string; created_at: string }

export function logs(sb: SupabaseClient) {
  return {
    async throws(playerIds: string[], since: string): Promise<ThrowLog[]> {
      if (!playerIds.length) return [];
      return must(await sb.from('player_throws').select('*').in('player_id', playerIds).gte('day', since).order('day', { ascending: false })) as ThrowLog[];
    },
    async addThrow(t: { player_id: string; day: string; kind: ThrowKind; throws: number | null; minutes: number | null; effort: number | null; note: string }): Promise<void> {
      must(await sb.from('player_throws').insert(t));
    },
    async removeThrow(id: string): Promise<void> {
      must(await sb.from('player_throws').delete().eq('id', id));
    },
    async armCare(playerIds: string[], since: string): Promise<ArmCareLog[]> {
      if (!playerIds.length) return [];
      return must(await sb.from('player_armcare').select('*').in('player_id', playerIds).gte('day', since).order('day', { ascending: false })) as ArmCareLog[];
    },
    async setArmCare(a: { player_id: string; day: string; role: string; done: ArmCareDone }): Promise<void> {
      must(await sb.from('player_armcare').upsert({ ...a, updated_at: new Date().toISOString() }));
    },
    async drills(playerIds: string[]): Promise<Drill[]> {
      if (!playerIds.length) return [];
      return must(await sb.from('drills').select('*').in('player_id', playerIds).order('created_at')) as Drill[];
    },
    async addDrill(d: { player_id: string; name: string; how: string; measure: string; unit: string; higher_better: boolean }): Promise<void> {
      must(await sb.from('drills').insert(d));
    },
    async setDrillActive(id: string, active: boolean): Promise<void> {
      must(await sb.from('drills').update({ active }).eq('id', id));
    },
    async drillLogs(playerIds: string[]): Promise<DrillLog[]> {
      if (!playerIds.length) return [];
      return must(await sb.from('drill_logs').select('*').in('player_id', playerIds).order('day')) as DrillLog[];
    },
    async logDrill(l: { drill_id: string; player_id: string; day: string; value: number | null; note: string }): Promise<void> {
      must(await sb.from('drill_logs').insert(l));
    },
    async removeDrillLog(id: string): Promise<void> {
      must(await sb.from('drill_logs').delete().eq('id', id));
    },
  };
}

/** Progress on one drill: plain counts from what he recorded, first and latest against each other. No score. */
export interface DrillProgress { entries: number; first: number | null; latest: number | null; best: number | null; change: number | null; values: Array<{ day: string; value: number }> }
export function drillProgress(d: Drill, all: DrillLog[]): DrillProgress {
  const values = all.filter((l) => l.drill_id === d.id && typeof l.value === 'number').map((l) => ({ day: l.day, value: Number(l.value) }));
  const nums = values.map((v) => v.value);
  const first = nums.length ? nums[0] : null;
  const latest = nums.length ? nums[nums.length - 1] : null;
  const best = nums.length ? (d.higher_better ? Math.max(...nums) : Math.min(...nums)) : null;
  return { entries: all.filter((l) => l.drill_id === d.id).length, first, latest, best, change: nums.length >= 2 ? latest! - first! : null, values };
}

/** Days in the last `days` (today included) with at least one throwing log. */
export function throwingDays(t: ThrowLog[], today: string, days = 7): number {
  const from = shift(today, -(days - 1));
  return new Set(t.filter((x) => x.day >= from && x.day <= today).map((x) => x.day)).size;
}
export function shift(d: string, n: number): string {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}

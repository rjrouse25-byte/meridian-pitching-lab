import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db, displayName } from '../db';
import { CheckInForm } from './practice';
import { finishSession } from '../lib/bullpen';

/**
 * Nothing left out: every bullpen from today that has pitches but no arm feel after throwing.
 * Covers cards never ended on this phone and helper cards that came in by sync.
 */
export function NeedsArmFeel({ date }: { date: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const list = useLiveQuery(async () => {
    const [sessions, pitches, checkins] = await Promise.all([
      db.sessions.where('date').equals(date).toArray(),
      db.pitches.where('date').equals(date).toArray(),
      db.checkins.where('date').equals(date).toArray(),
    ]);
    const counted = new Map<string, number>();
    for (const p of pitches) counted.set(p.sessionId, (counted.get(p.sessionId) ?? 0) + 1);
    const done = new Set(checkins.filter((c) => c.timing === 'after' && c.sessionId).map((c) => c.sessionId!));
    const out = [];
    for (const s of sessions) {
      const n = counted.get(s.id) ?? 0;
      if (!n || s.stopped || done.has(s.id)) continue;
      const a = await db.athletes.get(s.athleteId);
      if (a) out.push({ s, a, n });
    }
    return out;
  }, [date]);
  if (!list || !list.length) return null;
  return (
    <section className="panel private needs-feel">
      <h2>Still needs arm feel after throwing</h2>
      <ul className="cards">
        {list.map(({ s, a, n }) => (
          <li key={s.id}>
            <div className="row">
              <span className="grow"><strong>{displayName(a)}</strong> · {n} pitches{s.source === 'helper' ? ' · helper' : s.status === 'open' ? ' · not ended' : ''}</span>
              {open !== s.id && <button className="btn small primary" onClick={() => setOpen(s.id)}>Record</button>}
            </div>
            {open === s.id && (
              <CheckInForm
                athleteId={a.id} date={date} timing="after" sessionId={s.id}
                onCancel={() => setOpen(null)}
                onDone={async () => { setOpen(null); if (s.status === 'open') await finishSession(db, s.id); }}
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

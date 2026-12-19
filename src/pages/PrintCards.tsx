import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { navigate } from '../components/common';
import { BOX_LIMIT, playerCode, prettyDate } from '../lib/bullpen';
import type { PitchSession } from '../types';

/** Three cut-apart 20-pitch cards on one US Letter page. Codes only: no names, photos or health details. */
export function PrintCards({ groupId }: { groupId: string | null }) {
  const sessions = useLiveQuery(async () => (groupId ? (await db.sessions.where('groupId').equals(groupId).toArray()).sort((a, b) => a.lane - b.lane) : []), [groupId]);
  if (!sessions) return null;
  const lanes: Array<PitchSession | null> = [1, 2, 3].map((n) => sessions.find((s) => s.lane === n) ?? null);
  const radarLane = sessions.find((s) => s.radar)?.lane ?? 1;
  return (
    <div className="print-page">
      <div className="no-print row">
        <button className="btn primary" onClick={() => window.print()}>Print</button>
        <button className="btn ghost" onClick={() => navigate(groupId ? `/practice/group/${groupId}` : '/practice')}>Back</button>
        <span className="hint">US Letter, portrait. Cut on the dashed lines.</span>
      </div>
      <div className="sheet">
        {lanes.map((s, i) => (
          <div className="pcard" key={i}>
            <div className="pc-head"><strong>MERIDIAN / BULLPEN</strong><span>20 PITCHES</span></div>
            <div className="pc-lane">LANE {i + 1} / {radarLane === i + 1 ? 'RADAR' : 'CHART'}</div>
            <div className="pc-fields">
              <span>Code <b>{s ? playerCode(s.athleteId) : ''}</b></span>
              <span>Date <b>{s ? prettyDate(s.date) : ''}</b></span>
              <span>Effort <b>{s?.setup.effort ?? ''}</b></span>
              <span>Dist. <b>{s?.setup.distance ?? ''}</b></span>
              <span>Rubber <b>{s?.setup.rubber ?? ''}</b></span>
              <span>Start <b>{s?.setup.start ?? ''}</b></span>
            </div>
            <p className="pc-small">Catcher calls. Partner records. Mitt centered, 30″ high. Score the ball at arrival, before framing.</p>
            <table className="pc-key">
              <tbody>
                <tr><td>T</td><td>Within 6″ of the set pocket</td></tr>
                <tr><td>Z</td><td>Rest of the 17″ × 24″ box</td></tr>
                <tr><td>O</td><td>Outside the box or bounced</td></tr>
                <tr><td>?</td><td>Unsure or view blocked</td></tr>
              </tbody>
            </table>
            <table className="pc-rows">
              <thead><tr><th>#</th><th>Pitch</th><th>Call</th><th>mph</th></tr></thead>
              <tbody>
                {Array.from({ length: BOX_LIMIT }, (_, k) => (
                  <tr key={k} className={(k + 1) % 5 === 0 && k < BOX_LIMIT - 1 ? 'five' : ''}><td>{k + 1}</td><td /><td /><td /></tr>
                ))}
              </tbody>
            </table>
            <div className="pc-totals">
              <span>Total pitches ____</span>
              <span>T / scored ____</span>
              <span>(T + Z) / scored ____</span>
            </div>
            <p className="pc-small">Scored = T + Z + O. Count every pitch. Leave missing mph blank. Stop at the individual limit or earlier.</p>
          </div>
        ))}
      </div>
    </div>
  );
}

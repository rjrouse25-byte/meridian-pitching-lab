import { BackupNudge } from '../components/Safekeeping';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { db } from '../db';
import { Photo, navigate } from '../components/common';
import { normalize } from '../lib/names';
import type { Hand } from '../types';
import { GRADES, gradeFromGradYear, gradeLabel } from '../lib/grade';
import { pitcherProgress, rankOverall, readStandards } from '../lib/progress';

const HANDS: Array<[Hand, string]> = [['R', 'Right'], ['L', 'Left']];

export function Roster() {
  const athletes = useLiveQuery(() => db.athletes.toArray(), []);
  const [q, setQ] = useState('');
  const [grade, setGrade] = useState<number | null>(null);
  const [hand, setHand] = useState<Hand>('');
  const [showArchived, setShowArchived] = useState(false);
  const [order, setOrder] = useState<'best' | 'name'>(() => (localStorage.getItem('roster-order') === 'name' ? 'name' : 'best'));
  const pickOrder = (o: 'best' | 'name') => { setOrder(o); localStorage.setItem('roster-order', o); };
  // Same order as Best overall on the Stats tab. Pitchers without enough bullpen data follow, A to Z.
  const place = useLiveQuery(async () => {
    const [list, sessions, pitches] = await Promise.all([db.athletes.filter((a) => !a.archived && !a.staff).toArray(), db.sessions.toArray(), db.pitches.toArray()]);
    const progress = new Map(list.map((a) => [a.id, pitcherProgress(a.id, sessions, pitches, [])]));
    return new Map(rankOverall(list.map((a) => a.id), progress, readStandards()).map((r, i) => [r.athleteId, i + 1]));
  }, []);

  const list = useMemo(() => {
    const nq = normalize(q);
    return (athletes ?? [])
      .filter((a) => !a.staff)
      .filter((a) => showArchived || !a.archived)
      .filter((a) => grade === null || gradeFromGradYear(a.gradYear) === grade)
      .filter((a) => !hand || a.throws === hand)
      .filter((a) => !nq || normalize(`${a.firstName}${a.preferredName}${a.lastName}`).includes(nq) || a.jersey === q.trim())
      .sort((x, y) => {
        if (order === 'best') {
          const px = place?.get(x.id) ?? Infinity;
          const py = place?.get(y.id) ?? Infinity;
          if (px !== py) return px - py;
        }
        return x.lastName.localeCompare(y.lastName) || x.firstName.localeCompare(y.firstName);
      });
  }, [athletes, q, grade, hand, showArchived, order, place]);

  if (!athletes) return null;

  return (
    <div>
      <header className="page-head">
        <h1>Roster</h1>
        <button className="btn primary" onClick={() => navigate('/athlete/new')}>Add player</button>
      </header>
      <input className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or number" aria-label="Search roster" />
      <div className="chips">
        <button className={`chip ${order === 'best' ? 'on' : ''}`} onClick={() => pickOrder('best')}>Best first</button>
        <button className={`chip ${order === 'name' ? 'on' : ''}`} onClick={() => pickOrder('name')}>A to Z</button>
      </div>
      <div className="chips">
        <button className={`chip ${grade === null ? 'on' : ''}`} onClick={() => setGrade(null)}>All grades</button>
        {GRADES.map(([n, label]) => (
          <button key={n} className={`chip ${grade === n ? 'on' : ''}`} onClick={() => setGrade(grade === n ? null : n)}>{label}</button>
        ))}
        {HANDS.map(([h, label]) => (
          <button key={h} className={`chip ${hand === h ? 'on' : ''}`} onClick={() => setHand(hand === h ? '' : h)}>{label}-handed</button>
        ))}
      </div>
      <BackupNudge players={athletes.filter((a) => !a.fictional).length} />
      {athletes.length === 0 ? (
        <div className="empty">
          <p>No players yet.</p>
          <p className="hint">Add your first player, or load the fictional practice roster from Settings.</p>
          <p><a className="btn" href="#/settings">Lost your roster? Rebuild it</a></p>
        </div>
      ) : (
        <>
          <p className="count">{list.length} of {athletes.filter((a) => !a.staff && (showArchived || !a.archived)).length}</p>
          <div className="grid">
            {list.map((a) => (
              <button key={a.id} className={`card ${a.archived ? 'archived' : ''}`} onClick={() => navigate(`/athlete/${a.id}`)}>
                {order === 'best' && place?.get(a.id) && <span className="place-badge" aria-label={`Overall ${place.get(a.id)}`}>{place.get(a.id)}</span>}
                <Photo athlete={a} size={112} />
                <span className="card-name">{a.preferredName || a.firstName}</span>
                <span className="card-last">{a.lastName}</span>
                <span className="card-meta">
                  {a.jersey && `#${a.jersey}`} {gradeLabel(a.gradYear)} {a.throws && `${a.throws}HP`}
                </span>
                {a.fictional && <span className="tag">Fictional</span>}
              </button>
            ))}
          </div>
          <label className="toggle">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived players
          </label>
          <section className="panel coaches-section">
            <h2>Coaches</h2>
            <p className="hint">Your own pitcher profile, for testing the player app and logging your own throwing. Kept out of the roster, Stats, Depth and the name trainer.</p>
            <div className="grid">
              {athletes.filter((a) => a.staff && !a.archived).map((a) => (
                <button key={a.id} className="card" onClick={() => navigate(`/athlete/${a.id}`)}>
                  <Photo athlete={a} size={112} />
                  <span className="card-name">{a.firstName}</span>
                  <span className="card-last">{a.lastName}</span>
                </button>
              ))}
            </div>
            <button className="btn" onClick={() => navigate('/athlete/new?staff=1')}>Add a coach profile</button>
          </section>
        </>
      )}
    </div>
  );
}

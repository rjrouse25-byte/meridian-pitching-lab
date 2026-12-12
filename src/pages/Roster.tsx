import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { db } from '../db';
import { Photo, navigate } from '../components/common';
import { normalize } from '../lib/names';
import type { Hand, Level } from '../types';

const LEVELS: Level[] = ['Varsity', 'JV', 'Freshman'];
const HANDS: Array<[Hand, string]> = [['R', 'Right'], ['L', 'Left']];

export function Roster() {
  const athletes = useLiveQuery(() => db.athletes.toArray(), []);
  const [q, setQ] = useState('');
  const [level, setLevel] = useState<Level>('');
  const [hand, setHand] = useState<Hand>('');
  const [showArchived, setShowArchived] = useState(false);

  const list = useMemo(() => {
    const nq = normalize(q);
    return (athletes ?? [])
      .filter((a) => showArchived || !a.archived)
      .filter((a) => !level || a.level === level)
      .filter((a) => !hand || a.throws === hand)
      .filter((a) => !nq || normalize(`${a.firstName}${a.preferredName}${a.lastName}`).includes(nq) || a.jersey === q.trim())
      .sort((x, y) => x.lastName.localeCompare(y.lastName) || x.firstName.localeCompare(y.firstName));
  }, [athletes, q, level, hand, showArchived]);

  if (!athletes) return null;

  return (
    <div>
      <header className="page-head">
        <h1>Roster</h1>
        <button className="btn primary" onClick={() => navigate('/athlete/new')}>Add athlete</button>
      </header>
      <input className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or number" aria-label="Search roster" />
      <div className="chips">
        <button className={`chip ${level === '' ? 'on' : ''}`} onClick={() => setLevel('')}>All levels</button>
        {LEVELS.map((l) => (
          <button key={l} className={`chip ${level === l ? 'on' : ''}`} onClick={() => setLevel(level === l ? '' : l)}>{l}</button>
        ))}
        {HANDS.map(([h, label]) => (
          <button key={h} className={`chip ${hand === h ? 'on' : ''}`} onClick={() => setHand(hand === h ? '' : h)}>{label}-handed</button>
        ))}
      </div>
      {athletes.length === 0 ? (
        <div className="empty">
          <p>No athletes yet.</p>
          <p className="hint">Add your first athlete, or load the fictional practice roster from Settings.</p>
        </div>
      ) : (
        <>
          <p className="count">{list.length} of {athletes.filter((a) => showArchived || !a.archived).length}</p>
          <div className="grid">
            {list.map((a) => (
              <button key={a.id} className={`card ${a.archived ? 'archived' : ''}`} onClick={() => navigate(`/athlete/${a.id}`)}>
                <Photo athlete={a} size={112} />
                <span className="card-name">{a.preferredName || a.firstName}</span>
                <span className="card-last">{a.lastName}</span>
                <span className="card-meta">
                  {a.jersey && `#${a.jersey}`} {a.level} {a.throws && `${a.throws}HP`}
                </span>
                {a.fictional && <span className="tag">Fictional</span>}
              </button>
            ))}
          </div>
          <label className="toggle">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived athletes
          </label>
        </>
      )}
    </div>
  );
}

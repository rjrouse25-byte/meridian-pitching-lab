import { useEffect, useState } from 'react';
import { useHashRoute } from './components/common';
import { Messages } from './pages/Messages';
import { AthleteForm } from './pages/AthleteForm';
import { Intake } from './pages/Intake';
import { CardView } from './pages/CardView';
import { Lanes } from './pages/Lanes';
import { PaperEntry } from './pages/PaperEntry';
import { Practice } from './pages/Practice';
import { Helper } from './pages/Helper';
import { ImportHelper } from './pages/ImportHelper';
import { PrintCards } from './pages/PrintCards';
import { PitcherProgressPage, Progress } from './pages/Progress';
import { Roster } from './pages/Roster';
import { Settings } from './pages/Settings';
import { Trainer } from './pages/Trainer';

const TABS: Array<[string, string]> = [
  ['/roster', 'Roster'],
  ['/practice', 'Practice'],
  ['/progress', 'Progress'],
  ['/train', 'Names'],
  ['/intake', 'History'],
  ['/settings', 'Settings'],
];

export function App() {
  const route = useHashRoute();
  const athleteMatch = /^\/athlete\/(.+)$/.exec(route);
  const [path, query = ''] = route.split('?');
  const param = (k: string) => new URLSearchParams(query).get(k);
  const groupMatch = /^\/practice\/group\/(.+)$/.exec(path);
  const progressMatch = /^\/progress\/(.+)$/.exec(path);
  const cardMatch = /^\/practice\/card\/(.+)$/.exec(path);
  let page;
  if (groupMatch) page = <Lanes key={groupMatch[1]} groupId={decodeURIComponent(groupMatch[1])} />;
  else if (cardMatch) page = <CardView key={cardMatch[1]} id={decodeURIComponent(cardMatch[1])} />;
  else if (path === '/practice/paper') page = <PaperEntry key={query} sessionId={param('session')} />;
  else if (path === '/practice/messages') page = <Messages date={param('date')} />;
  else if (path === '/practice/import') page = <ImportHelper />;
  else if (path === '/practice/print') page = <PrintCards groupId={param('group')} />;
  else if (path.startsWith('/practice')) page = <Practice />;
  else if (progressMatch) page = <PitcherProgressPage key={progressMatch[1]} id={decodeURIComponent(progressMatch[1])} />;
  else if (path.startsWith('/progress')) page = <Progress />;
  else if (athleteMatch) page = <AthleteForm key={athleteMatch[1]} id={decodeURIComponent(athleteMatch[1])} />;
  else if (route.startsWith('/train')) page = <Trainer />;
  else if (route.startsWith('/intake')) page = <Intake />;
  else if (route.startsWith('/settings')) page = <Settings />;
  else page = <Roster />;

  // A helper's phone: charting only, no roster tabs.
  if (path === '/helper') {
    return (
      <div className="app helper-app">
        <UpdateBanner />
        <main><Helper /></main>
      </div>
    );
  }

  const active = athleteMatch ? '/roster' : TABS.find(([p]) => route.startsWith(p))?.[0] ?? '/roster';

  return (
    <div className="app">
      <UpdateBanner />
      <main>{page}</main>
      <nav className="tabs" aria-label="Sections">
        {TABS.map(([path, label]) => (
          <a key={path} href={`#${path}`} className={active === path ? 'on' : ''} aria-current={active === path ? 'page' : undefined}>{label}</a>
        ))}
      </nav>
    </div>
  );
}

function UpdateBanner() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const on = () => setReady(true);
    window.addEventListener('app-update-ready', on);
    return () => window.removeEventListener('app-update-ready', on);
  }, []);
  if (!ready) return null;
  return (
    <div className="update-banner no-print" role="status">
      <span>A new version is ready. Your data stays.</span>
      <button className="btn small primary" onClick={() => window.location.reload()}>Reload</button>
    </div>
  );
}

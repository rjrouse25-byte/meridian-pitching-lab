import { useEffect, useState } from 'react';
import { db } from './db';
import { PlayerSync } from './components/PlayerApp';
import { pullHelperCards, pushRoster, teamKey } from './lib/sync';
import { TestDayPage } from './pages/TestDay';
import { useHashRoute, useTopOn } from './components/common';
import { Brand } from './components/Brand';
import { Messages } from './pages/Messages';
import { More } from './pages/More';
import { DepthChart } from './pages/DepthChart';
import { AthleteForm } from './pages/AthleteForm';
import { Intake } from './pages/Intake';
import { CardView } from './pages/CardView';
import { Chart } from './pages/Chart';
import { Lanes } from './pages/Lanes';
import { PaperEntry } from './pages/PaperEntry';
import { Practice } from './pages/Practice';
import { Helper } from './pages/Helper';
import { ImportHelper } from './pages/ImportHelper';
import { PrintCards } from './pages/PrintCards';
import { Progress } from './pages/Progress';
import { Readiness, ReadinessDetail } from './pages/Readiness';
import { Roster } from './pages/Roster';
import { Settings } from './pages/Settings';
import { Trainer } from './pages/Trainer';

// Bottom bar: the daily screens. Everything else lives under More.
const TABS: Array<[string, string, string]> = [
  ['/roster', 'Roster', 'M16 11a4 4 0 1 0-8 0 4 4 0 0 0 8 0ZM4 21a8 8 0 0 1 16 0'],
  ['/chart', 'Chart', 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-5a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0-3a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z'],
  ['/progress', 'Stats', 'M5 20V11m7 9V5m7 15v-6'],
  ['/depth', 'Depth', 'M4 6h16M4 12h16M4 18h10'],
  ['/more', 'More', 'M5 12h.01M12 12h.01M19 12h.01'],
];
const MORE_PATHS = ['/more', '/tests', '/practice', '/train', '/intake', '/settings'];

export function App() {
  const route = useHashRoute();
  useTopOn(route);
  const [path, query = ''] = route.split('?');
  const athleteMatch = /^\/athlete\/(.+)$/.exec(path);
  const param = (k: string) => new URLSearchParams(query).get(k);
  const groupMatch = /^\/practice\/group\/(.+)$/.exec(path);
  const cardMatch = /^\/practice\/card\/(.+)$/.exec(path);
  let page;
  if (groupMatch) page = <Lanes key={groupMatch[1]} groupId={decodeURIComponent(groupMatch[1])} />;
  else if (cardMatch) page = <CardView key={cardMatch[1]} id={decodeURIComponent(cardMatch[1])} />;
  else if (path === '/practice/paper') page = <PaperEntry key={query} sessionId={param('session')} />;
  else if (path === '/practice/messages') page = <Messages date={param('date')} />;
  else if (path === '/practice/import') page = <ImportHelper />;
  else if (path === '/practice/print') page = <PrintCards groupId={param('group')} />;
  else if (path.startsWith('/practice')) page = <Practice />;
  else if (path === '/readiness') page = <Readiness />;
  else if (path.startsWith('/readiness/')) page = <ReadinessDetail key={path} id={decodeURIComponent(path.slice('/readiness/'.length))} />;
  else if (path === '/chart') page = <Chart key={query} pick={param('p')} />;
  else if (path === '/depth') page = <DepthChart />;
  else if (path === '/more') page = <More />;
  else if (path === '/tests') page = <TestDayPage key={query} pick={param('p')} />;
  else if (path.startsWith('/progress')) page = <Progress />;
  else if (athleteMatch) page = <AthleteForm key={athleteMatch[1] + query} id={decodeURIComponent(athleteMatch[1])} staff={param('staff') === '1'} />;
  else if (route.startsWith('/train')) page = <Trainer />;
  else if (route.startsWith('/intake')) page = <Intake />;
  else if (route.startsWith('/settings')) page = <Settings />;
  else page = <Roster />;

  // A helper's phone: charting only, no roster tabs.
  if (path === '/helper') {
    return (
      <div className="app helper-app">
        <Brand slim />
        <UpdateBanner />
        <main><Helper query={query} /></main>
      </div>
    );
  }

  const active = athleteMatch ? '/roster' : MORE_PATHS.some((p) => path.startsWith(p)) ? '/more' : TABS.find(([p]) => path.startsWith(p))?.[0] ?? '/roster';

  return (
    <div className="app">
      {/* Charting: a thinner bar that scrolls away, so the pitcher strip can stay on top. */}
      <Brand slim={!!groupMatch || path === '/chart'} />
      <UpdateBanner />
      <HelperSync />
      <PlayerSync />
      <main>{page}</main>
      <nav className="tabs" aria-label="Sections">
        {TABS.map(([path, label, icon]) => (
          <a key={path} href={`#${path}`} className={active === path ? 'on' : ''} aria-current={active === path ? 'page' : undefined}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d={icon} /></svg>
            <span>{label}</span>
          </a>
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

/** On the pitching coach's phone: pulls helper cards every few seconds while the app is open. */
function HelperSync() {
  const [on, setOn] = useState(() => !!teamKey());
  useEffect(() => {
    const enable = () => setOn(!!teamKey());
    window.addEventListener('helper-sync-on', enable);
    return () => window.removeEventListener('helper-sync-on', enable);
  }, []);
  useEffect(() => {
    if (!on) return;
    let busy = false;
    const go = () => {
      if (busy || document.visibilityState === 'hidden' || !navigator.onLine) return;
      busy = true;
      void pushRoster(db).catch(() => undefined)
        .then(() => pullHelperCards(db)).catch(() => undefined)
        .finally(() => { busy = false; });
    };
    go();
    const t = setInterval(go, 8000);
    document.addEventListener('visibilitychange', go);
    window.addEventListener('online', go);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', go); window.removeEventListener('online', go); };
  }, [on]);
  return null;
}

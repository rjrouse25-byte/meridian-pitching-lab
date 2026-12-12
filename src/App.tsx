import { useHashRoute } from './components/common';
import { AthleteForm } from './pages/AthleteForm';
import { Intake } from './pages/Intake';
import { Roster } from './pages/Roster';
import { Settings } from './pages/Settings';
import { Trainer } from './pages/Trainer';

const TABS: Array<[string, string]> = [
  ['/roster', 'Roster'],
  ['/train', 'Names'],
  ['/intake', 'History'],
  ['/settings', 'Settings'],
];

export function App() {
  const route = useHashRoute();
  const athleteMatch = /^\/athlete\/(.+)$/.exec(route);
  let page;
  if (athleteMatch) page = <AthleteForm key={athleteMatch[1]} id={decodeURIComponent(athleteMatch[1])} />;
  else if (route.startsWith('/train')) page = <Trainer />;
  else if (route.startsWith('/intake')) page = <Intake />;
  else if (route.startsWith('/settings')) page = <Settings />;
  else page = <Roster />;

  const active = athleteMatch ? '/roster' : TABS.find(([p]) => route.startsWith(p))?.[0] ?? '/roster';

  return (
    <div className="app">
      <main>{page}</main>
      <nav className="tabs" aria-label="Sections">
        {TABS.map(([path, label]) => (
          <a key={path} href={`#${path}`} className={active === path ? 'on' : ''} aria-current={active === path ? 'page' : undefined}>{label}</a>
        ))}
      </nav>
    </div>
  );
}

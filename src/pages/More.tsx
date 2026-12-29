import { navigate } from '../components/common';

// Everything that is not used every day, one tap away from the bottom bar.
const ITEMS: Array<[string, string, string]> = [
  ['/practice', 'Practice', 'Arm check-ins, holds, this practice\'s pitch limit and effort, paper and helper cards'],
  ['/practice/messages', 'Player messages', 'Drafts to send through GameChanger'],
  ['/tests', 'Test day', 'Broad jump, med ball speed, height and weight every 6 to 8 weeks, with how to measure'],
  ['/train', 'Names', 'Learn faces and names'],
  ['/intake', 'Throwing history', 'Import the questionnaire'],
  ['/settings', 'Settings', 'Backup, helper sync, fictional roster'],
];

export function More() {
  return (
    <div>
      <header className="page-head"><h1>More</h1></header>
      <div className="more-list">
        {ITEMS.map(([path, label, hint]) => (
          <button key={path} className="more-item" onClick={() => navigate(path)}>
            <strong>{label}</strong>
            <span className="hint">{hint}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

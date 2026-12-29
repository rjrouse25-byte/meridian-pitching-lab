import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { PlanPage } from './PlanPage';
import '@fontsource/alfa-slab-one/latin-400.css';
import '../styles.css';

// Separate entry from the coach app: no database, no service worker, nothing stored on the player's phone.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PlanPage />
  </StrictMode>,
);

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { CoachPage } from './CoachPage';
import '@fontsource/alfa-slab-one/latin-400.css';
import '../styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CoachPage />
  </StrictMode>,
);

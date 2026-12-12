# Meridian Pitching Lab, first slice

Roster, photos (camera, library or a frame from a video), name pronunciation, a name-and-face trainer
with spaced review and mix-up tracking, throwing-history CSV import with proposed starting stages, backup and delete.

- Everything is stored on the device (IndexedDB). No server, no uploads, no face analysis.
- Fictional practice roster: Settings, Load fictional athletes.
- Developer commands (in app/): npm install, npm test (26 tests), npm run build (output in dist/).

## Decisions
- Mobile web app installable to the Home Screen; works offline through a service worker.
- Spaced review uses the open-source FSRS scheduler (ts-fsrs), target 92% recall.
- Starting-stage proposals are fixed rules in src/lib/intake.ts. Pain or a restriction always means hold.
- Health answers are stored in a separate table.
- iPhone may clear website data that goes unused; add to Home Screen and save backups.

## Publishing
Every push to main runs the tests, builds the app and publishes it to GitHub Pages (.github/workflows/pages.yml).

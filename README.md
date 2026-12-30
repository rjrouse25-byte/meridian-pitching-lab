# Moved

The app now lives at https://meridianpitching.github.io, built from https://github.com/meridianpitching/meridianpitching.github.io. This repository only publishes the forwarding page in `forward/`. Do not publish app changes from here.

# Meridian Pitching Lab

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

## Practice: 20-pitch bullpen (database version 2)
- Practice tab: private check-in, coach-approved plan (pitch ceiling, usual pitches, setup), groups of up to three lanes, one radar lane.
- One tap on T, Z, O or ? saves a pitch on the device immediately. Undo, edit by number, finish at any count, Stop & report.
- Live entry is off unless: no open hold, no questionnaire hold, nothing in today's check-in that stops throwing, an approved ceiling, and a complete check-in (or coach review of open items). Rules in src/lib/bullpen.ts, checked again inside the database write.
- Paper: three cut-apart cards per US Letter page (codes only), paper entry with merge preview by pitch number.
- Database version 2 only adds tables. Backups are version 2; version 1 backups still restore.
- The service worker is generated at build time with the full file list (vite.config.ts), so the app opens offline after one online visit.

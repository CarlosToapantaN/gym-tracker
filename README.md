# Gym Tracker

Personal workout log: a static, offline-first web app with no build step and no dependencies.

- `npm test` runs the logic and sync tests
- `npm start` serves it at http://localhost:8123
- On every release, bump `VERSION` in `sw.js` so installed copies update

Workouts live in the browser and, optionally, in a private GitHub repository chosen by the user. No workout data belongs in this repository.

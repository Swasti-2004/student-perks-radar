# Student Perks Radar

A student-only web app for discovering verified student offers (free storage, cloud credits, dev tools, and design software).

## Features

- **Student-Only Access:** Sign up requires a student email (`.edu`, `.ac.in`, `.edu.in`, etc.).
- **SQLite Database (`data/perks.db`):** Stores student accounts (`name`, `email`, `college`, hashed password) and login sessions.
- **Mini Software Factory (`.github/workflows/factory.yml`):** Automatically validates `offers.json` on every push and daily via GitHub Actions.

## Run Locally

Requires **Node.js 22+** (uses built-in `node:sqlite`, zero `npm install` needed):

```bash
node server.mjs
```

Then open `http://localhost:3000` in your browser.

## Validate Offers

```bash
node scripts/validate-offers.mjs
```

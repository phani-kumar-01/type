# TypeRush Lab Contest — Deployment & Contest-Day Guide

## Render Deployment Steps (Single Web Service + Postgres)
1. Push the `feat/lab-contest` branch to GitHub (keep `.env` and `students.csv` out of git — already ignored in `.gitignore`).
2. In Render, click **New + → Blueprint** and connect the repository (uses [render.yaml](render.yaml)), **or** create manually:
   - **PostgreSQL database** (`typerush-db`).
   - **Web Service** (`Node`):
     - Build command: `npm install && npm run build`
     - Start command: `npm start`
     - Environment variables:
       - `DATABASE_URL` — Internal Database URL from `typerush-db`
       - `ADMIN_PASSWORD` — Strong contest admin password
       - `NODE_ENV` — `production`
3. Open `https://<your-service>.onrender.com/admin`, sign in with `ADMIN_PASSWORD`, and upload `students.csv` (columns: `roll,name`).

## Contest-Day Guide
1. **Before players join:** Sign in at `/admin` and upload `students.csv`.
2. **Joining:** Share the main URL (`https://<your-service>.onrender.com`). Students enter their roll number, confirm their name, pick a car, and wait in the lobby.
   - Unknown roll numbers wait for admin approval under **Players**.
   - One device per roll number is enforced. If a student swaps laptops, click **Reset Device** next to their name.
3. **Starting a Round:** Click **Start Round** in `/admin`. The server splits eligible players into balanced heats of up to 5, shares one new lowercase word list across every heat, runs a 3-2-1 countdown, and times exactly 2 minutes.
4. **If a heat is interrupted or server restarts:** Reopen `/admin` and click **Rerun** on that heat. Completed heats stay saved in Postgres.
5. **Ties & Final:** Exact ties at a qualification cutoff trigger a **Rematch** button in `/admin`. With 5 or fewer players remaining, the round runs as the **FINAL**.
6. **Late joiners:** Anyone joining after the first round starts automatically enters spectator mode.
7. **Exporting results:** Click **Export CSV** in `/admin` at any time for `roll,name,round,heat,correct_chars,wpm,accuracy,position,qualified`.

## Local Development & Simulation
```bash
# Run tournament simulation (4, 12, 67, 80, 200 players)
node scripts/simulate.js

# Or any custom player count
node scripts/simulate.js 135

# Start server locally (uses in-memory DB if DATABASE_URL is unset)
npm run build && npm start
```

# TypeRush Lab Contest — Neon Postgres + Render Guide

## 1. Set Up Neon Postgres (`https://neon.tech`)
1. Create a free project in **Neon** and copy the pooled **Connection String** (`postgresql://...?sslmode=require`).
2. `server/db.js` auto-enables SSL for `neon.tech` and automatically creates all tables (`students`, `players`, `rounds`, `heats`, `heat_players`, `results`) on startup.
3. For local testing against Neon, copy `.env.example` to `.env` and paste your `DATABASE_URL` and `ADMIN_PASSWORD`. Without `DATABASE_URL`, the server uses the local `fake-db.json` fallback.

## 2. Deploy to Render (Single Web Service)
1. Push the `feat/lab-contest` branch to GitHub (`.env`, `students.csv`, and `fake-db.json` are gitignored).
2. In Render, click **New + → Blueprint** (uses [render.yaml](render.yaml)) or create a **Node Web Service**:
   - **Build command:** `npm install && npm run build`
   - **Start command:** `npm start`
   - **Environment variables:**
     - `DATABASE_URL` — your Neon Postgres connection string
     - `ADMIN_PASSWORD` — strong contest password (**required** when `NODE_ENV=production`)
     - `NODE_ENV` — `production`
3. Open `https://<your-service>.onrender.com/admin`, sign in with `ADMIN_PASSWORD`, and upload `students.csv` (`roll,name`).

## 3. Contest-Day Checklist
1. Sign in at `/admin` (sessions use stateless HMAC tokens, so server restarts do not log you out).
2. Upload `students.csv`.
3. Share `https://<your-service>.onrender.com` with students.
   - Roll lookup confirms names automatically.
   - Unknown roll numbers wait for admin approval (**Approve** or **Approve All**).
   - One device per roll number is enforced (**Reset Device** if a student swaps laptops).
   - Use the **Players search box** to find any roll/name quickly in a 67–200 student lab.
4. Click **Start Round** — balanced heats of up to 5 start simultaneously with a 3-2-1 countdown and 2-minute server timer:
   - Round 1 heats → **Suzuka Night GP** (rain)
   - Sub-Finals (`>10` remaining) → **Monaco Harbor GP** (mist)
   - Semi-Finals (`6–10` remaining) → **Bahrain Desert GP** (dust)
   - Final (`≤5` remaining) → **Monza Grand Prix** (floodlit night)
   - Rematch (cutoff tie) → **Spa-Francorchamps** (frost/snow)
5. Watch the live progress bars & anti-cheat flag badges (`!`) in `/admin`. Use **Rerun** if any heat is interrupted.
6. Click **Export CSV** anytime for `roll,name,round,heat,correct_chars,wpm,accuracy,position,qualified`.
7. After a dry run, use **Reset Contest** (keeps `students.csv` intact).

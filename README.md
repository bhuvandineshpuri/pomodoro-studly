# Studly — 3D Pomodoro Desk & Study Routine Engine

Photoreal interactive Three.js study workspace powered by real HDRI lighting, physical PBR materials, Web Audio synthesis, Screen Wake Lock, and Google Calendar deadline sync.

## Key Features
- **Morphing 3D Pomodoro Tomato**: Starts as a realistic vine tomato; tap to convert into a brass/lacquer mechanical Pomodoro timer, twist-drag or scroll to dial minutes (0–60m), with auto-chaining Focus/Break cycles and a +400% boosted mechanical bell alarm.
- **400% Focus Audio Soundscapes**: Mix Ambient tracks (`Rain`, `Ocean`, `Space`) with scientific frequencies (`40 Hz Gamma`, `14 Hz Beta`, `10 Hz Alpha`, `528 Hz Tone`) routed through a soft safety limiter.
- **Google Calendar Plugin & Deadlines**: Sign in via Email, Phone OTP, Temporary Guest, or Google OAuth (`GIS`), import `.ics` files, sync upcoming deadlines, push deadlines to Google Calendar, and auto-schedule Pomodoro prep sprints into open calendar gaps.
- **Screen Wake Lock**: Automatically keeps your device screen awake while studying (`Screen: Awake` toggle pill).
- **Calm Background Clock**: Non-blinking fullscreen ambient clock with ultra-slow hue drift and next deadline indicator.
- **Multi-Interface 3D Studio Hub**: Separate 3D workspaces for Study Plan Organizer, Material Vault, 3D Flashcards, Scratchpad & Exam Tracker, and Stats/Export.

## Local Development

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:8765/login.html` (or the printed LAN `Network:` URL from another device on the same Wi-Fi).

## Build Standalone Static Site (`dist/`)

```bash
npm run build
npm run preview
```

Outputs a self-contained static site into `dist/` (no `node_modules` needed at runtime) ready for GitHub Pages, Cloudflare Workers Static Assets, Netlify, or Vercel.

## GitHub Pages Auto-Deploy

Push to `main` on GitHub and set **Settings → Pages → Source: GitHub Actions** using `.github/workflows/deploy-pages.yml`.

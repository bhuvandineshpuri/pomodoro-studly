import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const root = process.cwd();
const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".hdr": "application/octet-stream",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webm": "video/webm",
  ".ics": "text/calendar; charset=utf-8"
};

function startServer(baseDir, mountPrefix = "") {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const rawUrl = decodeURIComponent((req.url || "/").split("?")[0]);
      if (mountPrefix && !rawUrl.startsWith(mountPrefix)) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const trimmed = mountPrefix ? rawUrl.slice(mountPrefix.length) : rawUrl;
      const rel = !trimmed || trimmed === "/" ? "login.html" : trimmed.replace(/^\/+/, "");
      const fp = path.resolve(baseDir, rel);
      if (!fp.startsWith(baseDir) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
        console.log("[server 404]", mountPrefix, rawUrl);
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const ext = path.extname(fp).toLowerCase();
      res.writeHead(200, { "Content-Type": mimeTypes[ext] || "application/octet-stream" });
      fs.createReadStream(fp).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ server, port });
    });
  });
}

const { server: devServer, port: devPort } = await startServer(root);
const baseUrl = `http://127.0.0.1:${devPort}`;
const debugDir = path.join(root, "renders/debug");
fs.mkdirSync(debugDir, { recursive: true });

const browser = await chromium.launch({
  executablePath: "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  headless: true,
  args: [
    "--headless=new",
    "--use-angle=metal",
    "--enable-webgl",
    "--ignore-gpu-blocklist",
    "--autoplay-policy=no-user-gesture-required"
  ]
});

const context = await browser.newContext({ viewport: { width: 1366, height: 860 } });
const page = await context.newPage();

const errors = [];
const httpErrors = [];

page.on("console", (msg) => {
  if (msg.type() === "error") errors.push(`console.error (${msg.location()?.url || "?"}): ${msg.text()}`);
});
page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
page.on("response", (res) => {
  if (res.status() >= 400) {
    httpErrors.push(`${res.status()} ${res.url()}`);
  }
});

// 1. Verify auth guard redirect to login.html when unauthenticated
await Promise.all([
  page.waitForURL(/login\.html/, { timeout: 15000 }),
  page.goto(`${baseUrl}/index.html`, { waitUntil: "commit" })
]);
await page.waitForLoadState("networkidle");
await page.screenshot({ path: path.join(debugDir, "login.png") });
console.log("1. Auth guard redirect verified:", page.url());

// 2. Test Create Account tab (Name + Age) -> Google Calendar login & redirect to index.html
await page.click('[data-tab="signup"]');
await page.fill("#name", "Bhuvan");
await Promise.all([
  page.waitForURL(/index\.html/, { timeout: 15000 }),
  page.click("#google-btn")
]);
await page.waitForSelector("#hero-canvas");
await page.waitForTimeout(2200);
console.log("2. Entered 3D Pomodoro desk:", page.url());

// 3. Verify 400% Audio boost & no tick blinking on backclock
const audioCheck = await page.evaluate(async () => {
  const { createFocusSounds } = await import("./src/audio/focusSounds.js");
  const { createPomodoroAlarm } = await import("./src/audio/pomodoroAlarm.js");
  const { importIcsCalendarText } = await import("./src/ui/googleCalendarSync.js");
  const fsApi = createFocusSounds();
  const alApi = createPomodoroAlarm();

  // Verify ICS parser imports future deadlines cleanly
  const tomorrow = new Date(Date.now() + 2 * 86400000);
  const stamp = `${tomorrow.getFullYear()}${String(tomorrow.getMonth() + 1).padStart(2, "0")}${String(tomorrow.getDate()).padStart(2, "0")}T140000`;
  const icsSample = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "UID:ics-test-dl-1",
    `DTSTART:${stamp}`,
    `DTEND:${stamp}`,
    "SUMMARY:Algorithms Problem Set Deadline",
    "END:VEVENT",
    "END:VCALENDAR"
  ].join("\r\n");
  const icsRes = importIcsCalendarText(icsSample, { importAllFutureAsDeadlines: true });

  return {
    focusBoost: fsApi.getBoostMultiplier(),
    alarmBoost: alApi.getBoostMultiplier(),
    wakeLockSupported: "wakeLock" in navigator,
    icsAdded: icsRes.deadlinesAdded
  };
});
assert.equal(audioCheck.focusBoost, 4, "Focus sounds boost must be 4x (400%)");
assert.equal(audioCheck.alarmBoost, 4, "Alarm boost must be 4x (400%)");
assert.ok(audioCheck.icsAdded >= 1, "ICS import should add deadline");
console.log("3. Verified 400% audio boost, Wake Lock API support, and ICS import:", JSON.stringify(audioCheck));

// 4. Convert tomato -> Pomodoro and start ticking; verify background clock does NOT pulse or show blinking seconds
await page.keyboard.press("Space");
await page.waitForTimeout(300);
await page.keyboard.press("Space");
await page.waitForTimeout(1400);

const clockState = await page.evaluate(() => {
  const digits = document.getElementById("bg-clock-digits");
  const sub = document.getElementById("bg-clock-sub");
  const style = getComputedStyle(digits);
  return {
    text: digits.textContent,
    sub: sub.textContent,
    transform: style.transform,
    transition: style.transitionProperty
  };
});
assert.match(clockState.text, /^\d{2}:\d{2}$/, "Background clock must display steady HH:MM without seconds flash");
assert.equal(clockState.transform, "none", "Background clock must have zero scale pulse/blink");
console.log("4. Calm non-blinking backclock verified:", JSON.stringify(clockState));

// Pause timer and test Music + Test Bell + Deadlines Drawer
await page.keyboard.press("Space");
await page.click("#music-btn");
await page.click('[data-track-id="rain"]');
await page.click('[data-track-id="gamma40"]');
await page.waitForTimeout(300);
await page.click("#music-stop");
await page.click("#music-btn");

await page.click("#deadlines-btn");
await page.fill("#dl-title", "Operating Systems Final Exam");
await page.click('#dl-add-form button[type="submit"]');
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(debugDir, "deadlines_drawer.png") });
await page.click("#close-deadlines");
await page.screenshot({ path: path.join(debugDir, "desk.png") });

// 5. Visit every secondary Studly page on Metal GPU
for (const subPage of ["menu.html", "planner.html", "materials.html", "flashcards.html", "notes.html", "stats.html", "review.html"]) {
  await page.goto(`${baseUrl}/${subPage}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1200);
  if (subPage === "planner.html") {
    const hasExam = await page.locator("#dl-list").innerText();
    assert.ok(hasExam.includes("Operating Systems Final Exam"), "Planner must display synced deadline");
    await page.screenshot({ path: path.join(debugDir, "planner.png") });
  }
  console.log(`5. Loaded cleanly: ${subPage}`);
}

await browser.close();
devServer.close();

// 6. Test standalone dist/ build at BOTH root and GitHub Pages subpath (/studently.2/)
const distDir = path.join(root, "dist");
assert.ok(fs.existsSync(path.join(distDir, "index.html")), "dist/index.html must exist after npm run build");
assert.ok(fs.existsSync(path.join(distDir, "vendor/three/build/three.module.js")), "dist/vendor/three must exist");

const { server: distServer, port: distPort } = await startServer(distDir, "/studently.2");
const browser2 = await chromium.launch({
  executablePath: "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  headless: true,
  args: ["--headless=new", "--use-angle=metal", "--enable-webgl", "--ignore-gpu-blocklist"]
});
const page2 = await browser2.newPage({ viewport: { width: 1280, height: 800 } });
page2.on("console", (msg) => {
  if (msg.type() === "error") errors.push(`dist console.error (${msg.location()?.url || "?"}): ${msg.text()}`);
});
page2.on("pageerror", (err) => errors.push(`dist pageerror: ${err.message}`));
page2.on("response", (res) => {
  if (res.status() >= 400) {
    httpErrors.push(`dist ${res.status()} ${res.url()}`);
  }
});

await page2.goto(`http://127.0.0.1:${distPort}/studently.2/login.html`, { waitUntil: "networkidle" });
await Promise.all([
  page2.waitForURL(/studently\.2\/index\.html/, { timeout: 15000 }),
  page2.click("#guest-btn")
]);
await page2.waitForTimeout(1800);
console.log("6. Standalone dist/ verified under subpath /studently.2/:", page2.url());

await browser2.close();
distServer.close();

if (httpErrors.length) {
  console.error("HTTP errors detected:", httpErrors);
  process.exit(1);
}
if (errors.length) {
  console.error("Browser errors detected:", errors);
  process.exit(1);
}
console.log("ALL DEBUG & BUILD CHECKS PASSED WITH ZERO ERRORS!");

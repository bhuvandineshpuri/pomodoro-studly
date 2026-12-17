import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const rootDir = process.cwd();
const mimeTypes = {
  ".html": "text/html",
  ".js": "application/javascript",
  ".mjs": "application/javascript",
  ".css": "text/css",
  ".hdr": "application/octet-stream",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png"
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];
  const filePath = path.join(rootDir, urlPath === "/" ? "render-scene.html" : urlPath);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { "Content-Type": mimeTypes[ext] || "application/octet-stream" });
  fs.createReadStream(filePath).pipe(res);
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

fs.mkdirSync(path.join(rootDir, "renders/scene"), { recursive: true });

const browser = await chromium.launch({
  executablePath: "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  headless: true,
  args: ["--headless=new", "--use-angle=metal", "--enable-webgl", "--ignore-gpu-blocklist"]
});

const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on("console", (msg) => {
  if (msg.type() === "error") console.error("[browser error]", msg.text());
});
page.on("pageerror", (err) => console.error("[pageerror]", err.message));

await page.goto(`${baseUrl}/render-scene.html`);
await page.waitForFunction(() => window.__sceneReady === true, { timeout: 25000 });

const lightInfo = await page.evaluate(() => window.__lightInfo);
console.log("HDRI & Main Light Info:", JSON.stringify(lightInfo));

const views = ["best", "best_pomodoro", "front", "back", "left", "right", "top", "closeup_tomato", "closeup_glass"];
for (const view of views) {
  await page.evaluate((v) => window.renderSceneView(v), view);
  await page.screenshot({ path: path.join(rootDir, `renders/scene/${view}.png`) });
}

await browser.close();
server.close();

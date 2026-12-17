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
  const filePath = path.join(rootDir, urlPath === "/" ? "inspect-object.html" : urlPath);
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

const objects = [
  { name: "pomodoroTimer", modulePath: "/src/objects/pomodoroTimer.js", exportName: "createPomodoroTimer", hideStage: false },
  { name: "deskSurface", modulePath: "/src/objects/deskSurface.js", exportName: "createDeskSurface", hideStage: true },
  { name: "espressoGlass", modulePath: "/src/objects/espressoGlass.js", exportName: "createEspressoGlass", hideStage: false },
  { name: "studyNotebook", modulePath: "/src/objects/studyNotebook.js", exportName: "createStudyNotebook", hideStage: false },
  { name: "brassPen", modulePath: "/src/objects/brassPen.js", exportName: "createBrassPen", hideStage: false }
];

const targetFilter = process.argv[2];
const selected = targetFilter ? objects.filter((o) => o.name === targetFilter) : objects;

fs.mkdirSync(path.join(rootDir, "renders/objects"), { recursive: true });

const browser = await chromium.launch({
  executablePath: "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  headless: true,
  args: ["--headless=new", "--use-angle=metal", "--enable-webgl", "--ignore-gpu-blocklist"]
});

const page = await browser.newPage({ viewport: { width: 960, height: 720 } });
page.on("console", (msg) => {
  if (msg.type() === "error") console.error("[browser error]", msg.text());
});
page.on("pageerror", (err) => console.error("[pageerror]", err.message));

await page.goto(`${baseUrl}/inspect-object.html`);
await page.waitForFunction(() => window.__harnessReady === true);

const views = ["best", "front", "back", "left", "right", "top"];

for (const obj of selected) {
  const meta = await page.evaluate(
    ({ modulePath, exportName, hideStage }) => window.loadObjectForInspect(modulePath, exportName, hideStage),
    obj
  );
  console.log(`${obj.name} bounds:`, JSON.stringify(meta));
  for (const view of views) {
    await page.evaluate((v) => window.renderView(v), view);
    await page.screenshot({ path: path.join(rootDir, `renders/objects/${obj.name}_${view}.png`) });
  }
}

await browser.close();
server.close();

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const rootDir = process.cwd();
const mimeTypes = {
  ".html": "text/html",
  ".js": "application/javascript",
  ".mjs": "application/javascript",
  ".hdr": "application/octet-stream",
  ".jpg": "image/jpeg",
  ".png": "image/png"
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];
  const filePath = path.join(rootDir, urlPath === "/" ? "record-login-video.html" : urlPath);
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

fs.mkdirSync(path.join(rootDir, "assets/video"), { recursive: true });

const browser = await chromium.launch({
  executablePath: "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  headless: true,
  args: ["--headless=new", "--use-angle=metal", "--enable-webgl", "--ignore-gpu-blocklist"]
});

const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on("pageerror", (err) => console.error("[pageerror]", err.message));

await page.goto(`http://127.0.0.1:${port}/record-login-video.html`);
await page.waitForFunction(() => window.__recorderReady === true, { timeout: 25000 });

console.log("Recording 9.5s 3D Studly hero video on Metal GPU...");
const base64Webm = await page.evaluate(() => window.recordStudlyVideo(9500, 30));
const outPath = path.join(rootDir, "assets/video/studly-login-hero.webm");
fs.writeFileSync(outPath, Buffer.from(base64Webm, "base64"));
console.log("Saved video:", outPath, "size:", fs.statSync(outPath).size, "bytes");

await browser.close();
server.close();

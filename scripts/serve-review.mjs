import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const serveSubdir = process.env.SERVE_DIR || "";
const rootDir = serveSubdir ? path.resolve(process.cwd(), serveSubdir) : process.cwd();
const port = Number(process.env.PORT || 8765);
const host = process.env.HOST || "0.0.0.0";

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
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".webm": "video/webm",
  ".mp4": "video/mp4",
  ".ics": "text/calendar; charset=utf-8"
};

function getLanUrls(listenPort) {
  const urls = [];
  const nets = os.networkInterfaces();
  for (const ifaces of Object.values(nets)) {
    for (const iface of ifaces || []) {
      if (iface.family === "IPv4" && !iface.internal) {
        urls.push(`http://${iface.address}:${listenPort}/login.html`);
      }
    }
  }
  return urls;
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
  const relPath = urlPath === "/" ? "login.html" : urlPath.replace(/^\/+/, "");
  const filePath = path.resolve(rootDir, relPath);

  if (!filePath.startsWith(rootDir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { "Content-Type": mimeTypes[ext] || "application/octet-stream" });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(port, host, () => {
  console.log(`Studly server root: ${rootDir}`);
  console.log(`Local:   http://127.0.0.1:${port}/login.html`);
  for (const u of getLanUrls(port)) {
    console.log(`Network: ${u}`);
  }
});

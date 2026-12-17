import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const distDir = path.join(root, "dist");

fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(distDir, { recursive: true });

function copyFileRel(relPath, destRelPath = relPath) {
  const src = path.join(root, relPath);
  const dst = path.join(distDir, destRelPath);
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

function copyDirRel(relPath, destRelPath = relPath) {
  const src = path.join(root, relPath);
  const dst = path.join(distDir, destRelPath);
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(relPath, entry.name);
    const d = path.join(destRelPath, entry.name);
    if (entry.isDirectory()) copyDirRel(s, d);
    else copyFileRel(s, d);
  }
}

const htmlFiles = [
  "index.html",
  "login.html",
  "menu.html",
  "planner.html",
  "materials.html",
  "flashcards.html",
  "notes.html",
  "stats.html",
  "review.html",
  "google8b3b94098b0fedbd.html"
];

for (const file of htmlFiles) {
  const srcPath = path.join(root, file);
  if (!fs.existsSync(srcPath)) continue;
  let content = fs.readFileSync(srcPath, "utf8");
  content = content.replace(/(?:\.\/|\/)node_modules\/three\//g, "./vendor/three/");
  fs.writeFileSync(path.join(distDir, file), content);
}

for (const meta of ["manifest.json", "sw.js"]) {
  copyFileRel(meta);
}

// Copy app source
copyDirRel("src");

// Copy runtime assets (favicon, HDRI, video, reference images, canonical scene renders)
copyFileRel("assets/favicon.svg");
copyFileRel("assets/hdr/photo_studio_loft_hall_2k.hdr");
copyDirRel("assets/refs");
copyDirRel("assets/video");
for (const shot of [
  "best.png",
  "best_pomodoro.png",
  "closeup_tomato.png",
  "front.png",
  "back.png",
  "left.png",
  "right.png",
  "top.png"
]) {
  copyFileRel(`renders/scene/${shot}`);
}

// Copy minimal Three.js runtime dependencies into vendor/three
for (const threeFile of [
  "node_modules/three/build/three.module.js",
  "node_modules/three/build/three.core.js",
  "node_modules/three/examples/jsm/controls/OrbitControls.js",
  "node_modules/three/examples/jsm/loaders/HDRLoader.js",
  "node_modules/three/examples/jsm/utils/BufferGeometryUtils.js"
]) {
  const relUnderThree = threeFile.replace(/^node_modules\/three\//, "");
  copyFileRel(threeFile, path.join("vendor/three", relUnderThree));
}

// Disable Jekyll processing on GitHub Pages
fs.writeFileSync(path.join(distDir, ".nojekyll"), "");

console.log(`Built standalone static bundle in ${distDir}`);

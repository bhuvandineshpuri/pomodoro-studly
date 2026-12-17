import * as THREE from "three";

/**
 * Deterministic pseudo-random generator (Mulberry32) so procedural textures
 * render consistently across sessions.
 */
function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Creates a rounded-rectangle shape with straight spine side on -X
 * and rounded corners on +X.
 */
function createCoverBoardShape(xMin, xMax, zHalf, cornerRadius) {
  const shape = new THREE.Shape();
  const r = cornerRadius;
  shape.moveTo(xMin, -zHalf);
  shape.lineTo(xMax - r, -zHalf);
  shape.absarc(xMax - r, -zHalf + r, r, -Math.PI / 2, 0, false);
  shape.lineTo(xMax, zHalf - r);
  shape.absarc(xMax - r, zHalf - r, r, 0, Math.PI / 2, false);
  shape.lineTo(xMin, zHalf);
  shape.closePath();
  return shape;
}

/**
 * Generates high-resolution 1024x1024 procedural woven linen bookcloth textures
 * (SRGB color map + NoColorSpace bumpMap & roughnessMap).
 * When `topCoverFrame` is true, renders a subtle blind-debossed border frame
 * directly into the top cover's maps at matching thread density.
 */
function createLinenTextures({
  topCoverFrame = false,
  repeatX = 1,
  repeatY = 1,
  threadsAcross = 260,
  threadsDown = 360,
  seed = 104729,
} = {}) {
  const size = 1024;
  const colorCanvas = document.createElement("canvas");
  const bumpCanvas = document.createElement("canvas");
  const roughCanvas = document.createElement("canvas");
  colorCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  colorCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const cCtx = colorCanvas.getContext("2d");
  const bCtx = bumpCanvas.getContext("2d");
  const rCtx = roughCanvas.getContext("2d");

  const cImg = cCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  const cData = cImg.data;
  const bData = bImg.data;
  const rData = rImg.data;

  const rng = createRng(seed);

  // Per-thread color/thickness jitter tables for authentic linen slub
  const warpTone = new Float32Array(threadsAcross);
  const weftTone = new Float32Array(threadsDown);
  for (let i = 0; i < threadsAcross; i++) {
    warpTone[i] = (rng() - 0.5) * 18 + Math.sin(i * 0.37) * 3;
  }
  for (let j = 0; j < threadsDown; j++) {
    weftTone[j] = (rng() - 0.5) * 18 + Math.cos(j * 0.41) * 3;
  }

  // Base sage-slate bookcloth (#2e3a36 -> RGB 46, 58, 54)
  const baseR = 46;
  const baseG = 58;
  const baseB = 54;

  // Debossed frame bounds in UV space for the top cover (width ~1.055, depth 1.54)
  // Mapped to [0..1] across the board face
  const frameInsetU = 0.072;
  const frameInsetV = 0.052;
  const frameCornerR = 0.022;
  const grooveHalfW = 0.0048;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const ty = v * threadsDown;
    const jIdx = Math.floor(ty) % threadsDown;
    const fy = ty - Math.floor(ty); // 0..1 across weft thread

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const tx = u * threadsAcross;
      const iIdx = Math.floor(tx) % threadsAcross;
      const fx = tx - Math.floor(tx); // 0..1 across warp thread

      // Checkerboard plain weave over/under phase
      const warpOnTop = ((iIdx + jIdx) & 1) === 0;

      // Cross-sectional profile of warp and weft cylinders
      const warpArch = Math.sin(fx * Math.PI);
      const weftArch = Math.sin(fy * Math.PI);

      // Subtle thread twist fiber micro-noise
      const grain = (rng() - 0.5) * 8;

      let height;
      let threadDelta;
      if (warpOnTop) {
        height = 0.42 + 0.58 * warpArch * (0.72 + 0.28 * weftArch);
        threadDelta = warpTone[iIdx] * 0.75 + weftTone[jIdx] * 0.25;
      } else {
        height = 0.42 + 0.58 * weftArch * (0.72 + 0.28 * warpArch);
        threadDelta = weftTone[jIdx] * 0.75 + warpTone[iIdx] * 0.25;
      }

      let shade = (height - 0.55) * 26 + threadDelta * 0.45 + grain * 0.55;
      let bumpVal = 85 + height * 165 + grain * 1.4;
      // Roughness map multiplies material.roughness (0.78):
      // thread crowns ~0.88 * 0.78 = 0.69, crevices ~1.0 * 0.78 = 0.78
      let roughVal = 255 - height * 36 + grain * 0.8;

      // Subtle blind-debossed minimal border frame on the top cover
      if (topCoverFrame) {
        // Signed distance to a rounded-corner frame inset from the cover edges
        const left = frameInsetU;
        const right = 1.0 - frameInsetU;
        const top = frameInsetV;
        const bottom = 1.0 - frameInsetV;

        const cx = (left + right) * 0.5;
        const cy = (top + bottom) * 0.5;
        const hw = (right - left) * 0.5 - frameCornerR;
        const hh = (bottom - top) * 0.5 - frameCornerR;
        const qx = Math.abs(u - cx) - hw;
        const qy = Math.abs(v - cy) - hh;
        const outDist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
        const inDist = Math.min(Math.max(qx, qy), 0);
        const sdf = outDist + inDist - frameCornerR;
        const distFromRule = Math.abs(sdf);

        if (distFromRule < grooveHalfW * 1.8) {
          // Smooth bell curve compression from hot brass stamping die
          const norm = distFromRule / grooveHalfW;
          const press = Math.exp(-norm * norm * 1.65);
          // Compressed linen becomes flatter, slightly darker, and smoother/burnished
          bumpVal = bumpVal * (1 - 0.55 * press) + 28 * press;
          shade -= 11.5 * press;
          roughVal -= 68 * press;
        }
      }

      const idx = (y * size + x) * 4;
      cData[idx] = Math.max(0, Math.min(255, baseR + shade));
      cData[idx + 1] = Math.max(0, Math.min(255, baseG + shade * 1.05));
      cData[idx + 2] = Math.max(0, Math.min(255, baseB + shade));
      cData[idx + 3] = 255;

      const bByte = Math.max(0, Math.min(255, bumpVal));
      bData[idx] = bData[idx + 1] = bData[idx + 2] = bByte;
      bData[idx + 3] = 255;

      const rByte = Math.max(0, Math.min(255, roughVal));
      rData[idx] = rData[idx + 1] = rData[idx + 2] = rByte;
      rData[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);

  for (const tex of [map, bumpMap, roughnessMap]) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = 8;
  }

  return { map, bumpMap, roughnessMap };
}

/**
 * Generates high-resolution 1024x1024 archival cream paper-edge textures
 * showing fine horizontal stacked page-sheet striations (#efe6d5 / #d8ccb6).
 */
function createPaperEdgeTextures() {
  const size = 1024;
  const colorCanvas = document.createElement("canvas");
  const bumpCanvas = document.createElement("canvas");
  const roughCanvas = document.createElement("canvas");
  colorCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  colorCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const cCtx = colorCanvas.getContext("2d");
  const bCtx = bumpCanvas.getContext("2d");
  const rCtx = roughCanvas.getContext("2d");

  const cImg = cCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  const cData = cImg.data;
  const bData = bImg.data;
  const rData = rImg.data;

  const rng = createRng(88317);

  // ~140 stacked paper sheets across the 10.5mm block height
  const sheetCount = 136;
  const sheetTone = new Float32Array(sheetCount);
  const sheetGap = new Float32Array(sheetCount);
  for (let s = 0; s < sheetCount; s++) {
    // Subtle signature/quire variation every 16 sheets
    const quire = Math.sin((s / 16) * Math.PI * 2) * 3.0;
    sheetTone[s] = (rng() - 0.5) * 9 + quire;
    sheetGap[s] = 0.75 + rng() * 0.45;
  }

  // Base warm archival cream (#efe6d5 -> RGB 239, 230, 213)
  const baseR = 239;
  const baseG = 230;
  const baseB = 213;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    // Slight edge darkening right against the top & bottom cover boards
    const coverShadow =
      Math.exp(-v * 42) * 14 + Math.exp(-(1 - v) * 42) * 14;

    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Gentle organic micro-wave along the cut paper edge
      const wave = Math.sin(u * Math.PI * 6 + v * 12) * 0.12;
      const sy = (v * sheetCount + wave + sheetCount) % sheetCount;
      const sIdx = Math.floor(sy);
      const frac = sy - sIdx; // 0..1 within a single page edge

      // Distance from page seam (frac near 0 or 1 is the darker shadow line #d8ccb6)
      const ridge = Math.sin(frac * Math.PI);
      const seamFactor = Math.pow(ridge, 0.55); // bright convex sheet edge, crisp dark groove
      const groove = (1 - seamFactor) * sheetGap[sIdx];

      const microGrain = (rng() - 0.5) * 5;
      const shade =
        sheetTone[sIdx] - groove * 21.5 - coverShadow + microGrain * 0.6;

      const idx = (y * size + x) * 4;
      cData[idx] = Math.max(0, Math.min(255, baseR + shade));
      cData[idx + 1] = Math.max(0, Math.min(255, baseG + shade * 0.98));
      cData[idx + 2] = Math.max(0, Math.min(255, baseB + shade * 0.92));
      cData[idx + 3] = 255;

      const bByte = Math.max(
        0,
        Math.min(255, 65 + seamFactor * 175 + microGrain * 2)
      );
      bData[idx] = bData[idx + 1] = bData[idx + 2] = bByte;
      bData[idx + 3] = 255;

      const rByte = Math.max(
        0,
        Math.min(255, 222 + (1 - seamFactor) * 28 + microGrain * 1.5)
      );
      rData[idx] = rData[idx + 1] = rData[idx + 2] = rByte;
      rData[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);

  for (const tex of [map, bumpMap, roughnessMap]) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = 8;
  }

  return { map, bumpMap, roughnessMap };
}

/**
 * Generates procedural 512x1024 woven grosgrain ribbon textures
 * (#7a2021 deep terracotta/burgundy with transverse ribs and woven selvedge borders).
 */
function createRibbonTextures() {
  const width = 512;
  const height = 1024;
  const colorCanvas = document.createElement("canvas");
  const bumpCanvas = document.createElement("canvas");
  const roughCanvas = document.createElement("canvas");
  colorCanvas.width = bumpCanvas.width = roughCanvas.width = width;
  colorCanvas.height = bumpCanvas.height = roughCanvas.height = height;

  const cCtx = colorCanvas.getContext("2d");
  const bCtx = bumpCanvas.getContext("2d");
  const rCtx = roughCanvas.getContext("2d");

  const cImg = cCtx.createImageData(width, height);
  const bImg = bCtx.createImageData(width, height);
  const rImg = rCtx.createImageData(width, height);

  const cData = cImg.data;
  const bData = bImg.data;
  const rData = rImg.data;

  const rng = createRng(55219);
  const ribCount = 240;
  const warpThreads = 64;

  // #7a2021 -> RGB 122, 32, 33
  const baseR = 122;
  const baseG = 32;
  const baseB = 33;

  for (let y = 0; y < height; y++) {
    const v = y / height;
    const ribPhase = (v * ribCount) % 1;
    const ribArch = Math.sin(ribPhase * Math.PI);

    for (let x = 0; x < width; x++) {
      const u = x / width;
      const warpPhase = (u * warpThreads) % 1;
      const warpArch = Math.sin(warpPhase * Math.PI);

      // Woven selvedge edge detail along both borders (u < 0.08 or u > 0.92)
      const edgeDist = Math.min(u, 1 - u);
      const isSelvedge = edgeDist < 0.075;
      const selvedgeStitch = isSelvedge
        ? Math.sin(v * ribCount * Math.PI) * 0.4
        : 0;

      const micro = (rng() - 0.5) * 6;
      const weaveHeight = 0.65 * ribArch + 0.35 * warpArch + selvedgeStitch * 0.25;
      const shade =
        (weaveHeight - 0.55) * 24 +
        (isSelvedge ? -8 : 0) +
        micro * 0.6;

      const idx = (y * width + x) * 4;
      cData[idx] = Math.max(0, Math.min(255, baseR + shade));
      cData[idx + 1] = Math.max(0, Math.min(255, baseG + shade * 0.45));
      cData[idx + 2] = Math.max(0, Math.min(255, baseB + shade * 0.45));
      cData[idx + 3] = 255;

      const bByte = Math.max(0, Math.min(255, 70 + weaveHeight * 165 + micro));
      bData[idx] = bData[idx + 1] = bData[idx + 2] = bByte;
      bData[idx + 3] = 255;

      const rByte = Math.max(0, Math.min(255, 235 - weaveHeight * 40 + micro));
      rData[idx] = rData[idx + 1] = rData[idx + 2] = rByte;
      rData[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);

  for (const tex of [map, bumpMap, roughnessMap]) {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 5);
    tex.anisotropy = 8;
  }

  return { map, bumpMap, roughnessMap };
}

/**
 * Normalizes UVs on a cover board ExtrudeGeometry into [0..1] x [0..1]
 * matching the board's exact bounding box so textures map without distortion.
 */
function normalizeCoverBoardUVs(geometry, xMin, xMax, zMin, zMax) {
  const pos = geometry.attributes.position;
  const norm = geometry.attributes.normal;
  const uv = geometry.attributes.uv;
  const xSpan = xMax - xMin;
  const zSpan = zMax - zMin;

  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const ny = norm.getY(i);
    const nz = norm.getZ(i);

    let u = (px - xMin) / xSpan;
    let v = 1 - (pz - zMin) / zSpan;

    // Wrap edge bevels smoothly along their thickness so weave never stretches
    if (Math.abs(ny) < 0.45) {
      if (Math.abs(nz) > 0.65) {
        v += ((py - 0.0675) * Math.sign(nz)) / zSpan;
      } else {
        u += (0.0675 - py) / xSpan;
      }
    }
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
}

/**
 * Builds the rounded cloth spine with subtle French-groove hinge indentations
 * seamlessly bridging bottom cover (y = 0.000..0.016) and top cover (y = 0.119..0.135).
 */
function createSpineGeometry() {
  const bevel = 0.0018;
  // Offset the 2D XY profile inward by `bevel` so after bevel expansion the
  // outer crown lands at x = -0.560, top at y = 0.135, bottom at y = 0.000.
  const shape = new THREE.Shape();

  // Start tucked inside the top cover board (y = 0.119..0.135)
  shape.moveTo(-0.486, 0.131);
  // Emerge at top French-groove board junction
  shape.lineTo(-0.493, 0.135 - bevel);
  // Top French-groove indentation dip -> spine shoulder
  shape.bezierCurveTo(
    -0.500, 0.135 - bevel,
    -0.502, 0.1302 - bevel,
    -0.507, 0.1302 - bevel
  );
  shape.bezierCurveTo(
    -0.512, 0.1302 - bevel,
    -0.514, 0.135 - bevel,
    -0.521, 0.135 - bevel
  );

  // Smooth outer rounded spine arc along -X (crown at x = -0.560)
  shape.bezierCurveTo(
    -0.547, 0.135 - bevel,
    -0.560 + bevel, 0.104,
    -0.560 + bevel, 0.0675
  );
  shape.bezierCurveTo(
    -0.560 + bevel, 0.031,
    -0.547, 0.000 + bevel,
    -0.521, 0.000 + bevel
  );

  // Bottom French-groove indentation (arches slightly upward so min.y stays 0.000)
  shape.bezierCurveTo(
    -0.514, 0.000 + bevel,
    -0.512, 0.0044 + bevel,
    -0.507, 0.0044 + bevel
  );
  shape.bezierCurveTo(
    -0.502, 0.0044 + bevel,
    -0.500, 0.000 + bevel,
    -0.493, 0.000 + bevel
  );

  // Tuck into bottom cover board
  shape.lineTo(-0.486, 0.004);
  shape.lineTo(-0.486, 0.013);
  shape.lineTo(-0.498, 0.016 + bevel);

  // Inner spine hollow wall hugging the back of the paper block
  shape.bezierCurveTo(
    -0.532, 0.018,
    -0.544, 0.040,
    -0.544, 0.0675
  );
  shape.bezierCurveTo(
    -0.544, 0.095,
    -0.532, 0.117,
    -0.498, 0.119 - bevel
  );
  shape.lineTo(-0.486, 0.122);
  shape.closePath();

  const extrudeDepth = 1.54 - 2 * bevel;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeDepth,
    steps: 1,
    curveSegments: 24,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
  });

  geo.translate(0, 0, -extrudeDepth / 2);

  // Assign continuous arc-length UVs matching the bookcloth weave scale
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const coverWidth = 1.055;
  const coverDepth = 1.54;

  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    let py = pos.getY(i);
    const pz = pos.getZ(i);

    if (py < 0) {
      py = 0;
      pos.setY(i, 0);
    }

    const angle = Math.atan2(py - 0.0675, -(px + 0.495));
    const arcU = -(angle * 0.0675) / coverWidth;
    const v = 1 - (pz + coverDepth / 2) / coverDepth;
    uv.setXY(i, arcU, v);
  }
  pos.needsUpdate = true;
  uv.needsUpdate = true;

  return geo;
}

/**
 * Builds the archival cream paper block (y = 0.015..0.120, inset 0.025 from top,
 * bottom, and right fore-edge, with matching rounded fore-edge corners).
 */
function createPaperBlockGeometry() {
  const xRight = 0.56 - 0.025; // 0.535
  const xSpine = -0.525;
  const zHalf = 0.77 - 0.025; // 0.745
  const r = 0.018;

  const shape = new THREE.Shape();
  // Spine back has a gentle outward swell seated inside the spine cavity
  shape.moveTo(xSpine, -zHalf);
  shape.lineTo(xRight - r, -zHalf);
  shape.absarc(xRight - r, -zHalf + r, r, -Math.PI / 2, 0, false);
  shape.lineTo(xRight, zHalf - r);
  shape.absarc(xRight - r, zHalf - r, r, 0, Math.PI / 2, false);
  shape.lineTo(xSpine, zHalf);
  shape.quadraticCurveTo(xSpine - 0.016, 0, xSpine, -zHalf);

  const height = 0.12 - 0.015; // 0.105
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    steps: 1,
    curveSegments: 18,
    bevelEnabled: false,
  });

  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0.015, 0);

  // Continuous horizontal UVs around the exposed +Z, +X, -Z paper edges,
  // with v = normalized vertical height across the 0.105 page stack.
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);

    const v = Math.max(0, Math.min(1, (py - 0.015) / height));
    const theta = Math.atan2(pz, px + 0.25);
    const u = theta * 0.65;
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;

  return geo;
}

/**
 * Builds subtle archival cream paste-down endpapers inside the cover overhang
 * and woven head/tail endbands nestled at the spine ends of the paper block.
 */
function createInteriorTrimGroup(paperMat) {
  const trimGroup = new THREE.Group();

  // Paste-down endpapers inset ~0.011 from the cover edge so the cloth turn-in
  // border remains visible inside the 0.025 cover overhang
  const endpaperShape = createCoverBoardShape(-0.495, 0.549, 0.759, 0.024);
  const endpaperGeo = new THREE.ExtrudeGeometry(endpaperShape, {
    depth: 0.0012,
    steps: 1,
    curveSegments: 12,
    bevelEnabled: false,
  });
  endpaperGeo.rotateX(-Math.PI / 2);

  const bottomEndpaper = new THREE.Mesh(endpaperGeo, paperMat);
  bottomEndpaper.position.y = 0.0154;
  trimGroup.add(bottomEndpaper);

  const topEndpaper = new THREE.Mesh(endpaperGeo, paperMat);
  topEndpaper.position.y = 0.1184;
  trimGroup.add(topEndpaper);

  // Woven headband (+Z) and tailband (-Z) glued to the spine back of the paper block
  const bandShape = new THREE.Shape();
  bandShape.moveTo(-0.525, 0.016);
  bandShape.quadraticCurveTo(-0.540, 0.0675, -0.525, 0.119);
  bandShape.lineTo(-0.520, 0.119);
  bandShape.quadraticCurveTo(-0.534, 0.0675, -0.520, 0.016);
  bandShape.closePath();

  const bandGeo = new THREE.ExtrudeGeometry(bandShape, {
    depth: 0.012,
    steps: 1,
    curveSegments: 14,
    bevelEnabled: false,
  });

  const bandMat = new THREE.MeshStandardMaterial({
    color: 0xd9ceb8,
    roughness: 0.86,
    metalness: 0.0,
  });

  const headBand = new THREE.Mesh(bandGeo, bandMat);
  headBand.position.z = 0.735;
  trimGroup.add(headBand);

  const tailBand = new THREE.Mesh(bandGeo, bandMat);
  tailBand.position.z = -0.747;
  trimGroup.add(tailBand);

  return trimGroup;
}

/**
 * Creates a small minimalist gold-foil compass-star & fine ring emblem
 * seated cleanly on the upper center of the top cover.
 */
function createGoldFoilEmblem() {
  const emblemGroup = new THREE.Group();
  const foilMat = new THREE.MeshStandardMaterial({
    color: 0xd6b162,
    metalness: 0.9,
    roughness: 0.27,
  });

  // Fine outer circular ring
  const ringShape = new THREE.Shape();
  ringShape.absarc(0, 0, 0.044, 0, Math.PI * 2, false);
  const ringHole = new THREE.Path();
  ringHole.absarc(0, 0, 0.0395, 0, Math.PI * 2, true);
  ringShape.holes.push(ringHole);

  const ringGeo = new THREE.ExtrudeGeometry(ringShape, {
    depth: 0.0008,
    steps: 1,
    curveSegments: 32,
    bevelEnabled: false,
  });
  ringGeo.rotateX(-Math.PI / 2);

  // Delicate 4-point compass star inside the ring
  const starShape = new THREE.Shape();
  const outerR = 0.033;
  const innerR = 0.0075;
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    const rad = i % 2 === 0 ? outerR : innerR;
    const px = Math.cos(angle) * rad;
    const py = Math.sin(angle) * rad;
    if (i === 0) starShape.moveTo(px, py);
    else starShape.lineTo(px, py);
  }
  starShape.closePath();

  const starGeo = new THREE.ExtrudeGeometry(starShape, {
    depth: 0.0008,
    steps: 1,
    curveSegments: 8,
    bevelEnabled: false,
  });
  starGeo.rotateX(-Math.PI / 2);

  const ringMesh = new THREE.Mesh(ringGeo, foilMat);
  const starMesh = new THREE.Mesh(starGeo, foilMat);

  emblemGroup.add(ringMesh, starMesh);
  // Embedded 0.0003 into y = 0.135 top cover so it sits flush with zero floating/z-fighting
  emblemGroup.position.set(0.032, 0.1347, -0.22);

  return emblemGroup;
}

/**
 * Builds ONE single continuous thin bookmark ribbon mesh (width 0.055, thickness 0.0025)
 * emerging cleanly from inside the bottom page block (+Z), curving smoothly down over
 * the bottom cover edge onto y = 0.0005, and sweeping ~0.35 units forward-right onto
 * the desk surface with a clean V-notch tail.
 */
function createBookmarkRibbon(ribbonMat) {
  const width = 0.055;
  const thickness = 0.0025;
  const halfThick = thickness * 0.5;
  const halfWidth = width * 0.5;

  // Desk resting plane for ribbon center: bottom at y = 0.0005 -> center at 0.00175
  const deskCenterY = 0.0005 + halfThick;

  // Smooth spline emerging straight from inside the page block (z = 0.66, y = 0.024)
  // straight over the bottom cover edge (z = 0.770, y = 0.016) onto y = 0.0005,
  // then sweeping forward-right across the desk surface.
  const curve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-0.065, 0.024, 0.66),
      new THREE.Vector3(-0.065, 0.0192, 0.745),
      new THREE.Vector3(-0.065, 0.0178, 0.768),
      new THREE.Vector3(-0.065, 0.0166, 0.774),
      new THREE.Vector3(-0.065, 0.0108, 0.7785),
      new THREE.Vector3(-0.065, 0.0048, 0.784),
      new THREE.Vector3(-0.062, deskCenterY, 0.798),
      new THREE.Vector3(-0.042, deskCenterY, 0.835),
      new THREE.Vector3(0.025, deskCenterY, 0.925),
      new THREE.Vector3(0.105, deskCenterY, 1.032),
      new THREE.Vector3(0.165, deskCenterY, 1.115),
    ],
    false,
    "centripetal",
    0.5
  );

  const lengthSteps = 84;
  const widthSteps = 8; // Must be even so center column j = 4 aligns with V-notch apex
  const cols = widthSteps + 1;
  const notchDepth = 0.026; // Clean V-notch depth at the tail

  // Pre-sample frames along the curve using a stable horizontal side vector
  const worldUp = new THREE.Vector3(0, 1, 0);
  const centers = [];
  const tangents = [];
  const sideVecs = [];
  const normalVecs = [];
  const arcLengths = [0];

  for (let i = 0; i <= lengthSteps; i++) {
    const t = i / lengthSteps;
    const p = curve.getPoint(t);
    // Guarantee the ribbon never penetrates below y = 0.0005 on the desk
    if (p.z > 0.785 && p.y < deskCenterY) {
      p.y = deskCenterY;
    }

    const tan = curve.getTangent(t).normalize();
    const side = new THREE.Vector3().crossVectors(worldUp, tan).normalize();
    const norm = new THREE.Vector3().crossVectors(tan, side).normalize();
    if (norm.y < 0 && p.z > 0.785) {
      norm.negate();
    }

    centers.push(p);
    tangents.push(tan);
    sideVecs.push(side);
    normalVecs.push(norm);

    if (i > 0) {
      arcLengths.push(arcLengths[i - 1] + p.distanceTo(centers[i - 1]));
    }
  }

  const totalArc = arcLengths[lengthSteps];
  const tailT = tangents[lengthSteps];

  // Build top and bottom grids:
  // topGrid[i * cols + j], botGrid[i * cols + j]
  const positions = [];
  const uvs = [];
  const indices = [];

  const gridCount = (lengthSteps + 1) * cols;

  // Helper to push a vertex
  function addVertex(v3, u, v) {
    const idx = positions.length / 3;
    positions.push(v3.x, v3.y, v3.z);
    uvs.push(u, v);
    return idx;
  }

  const tmp = new THREE.Vector3();

  // Top vertices (indices 0 .. gridCount - 1)
  for (let i = 0; i <= lengthSteps; i++) {
    const t = i / lengthSteps;
    const c = centers[i];
    const side = sideVecs[i];
    const norm = normalVecs[i];
    const vCoord = arcLengths[i] / totalArc;

    // Smoothly taper last 12% of length into a crisp V-notch at the tail tip
    const tailBlend = t > 0.88 ? (t - 0.88) / 0.12 : 0;

    for (let j = 0; j <= widthSteps; j++) {
      const uFrac = (j / widthSteps) * 2 - 1; // -1..+1
      const wOffset = uFrac * halfWidth;
      const notchBack = (1 - Math.abs(uFrac)) * notchDepth * tailBlend;

      tmp
        .copy(c)
        .addScaledVector(side, wOffset)
        .addScaledVector(tailT, -notchBack)
        .addScaledVector(norm, halfThick);

      if (c.z > 0.785 && tmp.y < 0.0005 + thickness) {
        tmp.y = Math.max(tmp.y, 0.0005 + thickness);
      }

      addVertex(tmp, j / widthSteps, vCoord);
    }
  }

  // Bottom vertices (indices gridCount .. 2 * gridCount - 1)
  for (let i = 0; i <= lengthSteps; i++) {
    const t = i / lengthSteps;
    const c = centers[i];
    const side = sideVecs[i];
    const norm = normalVecs[i];
    const vCoord = arcLengths[i] / totalArc;
    const tailBlend = t > 0.88 ? (t - 0.88) / 0.12 : 0;

    for (let j = 0; j <= widthSteps; j++) {
      const uFrac = (j / widthSteps) * 2 - 1;
      const wOffset = uFrac * halfWidth;
      const notchBack = (1 - Math.abs(uFrac)) * notchDepth * tailBlend;

      tmp
        .copy(c)
        .addScaledVector(side, wOffset)
        .addScaledVector(tailT, -notchBack)
        .addScaledVector(norm, -halfThick);

      if (c.z > 0.785 && tmp.y < 0.0005) {
        tmp.y = 0.0005;
      }

      addVertex(tmp, j / widthSteps, vCoord);
    }
  }

  // Top & Bottom surface triangles
  for (let i = 0; i < lengthSteps; i++) {
    for (let j = 0; j < widthSteps; j++) {
      const t00 = i * cols + j;
      const t01 = t00 + 1;
      const t10 = (i + 1) * cols + j;
      const t11 = t10 + 1;

      // Top surface (normal +N)
      indices.push(t00, t01, t11, t00, t11, t10);

      // Bottom surface (normal -N)
      const b00 = gridCount + t00;
      const b01 = gridCount + t01;
      const b10 = gridCount + t10;
      const b11 = gridCount + t11;
      indices.push(b00, b11, b01, b00, b10, b11);
    }
  }

  // Side walls (left j = 0, right j = widthSteps)
  for (let i = 0; i < lengthSteps; i++) {
    const tl0 = i * cols;
    const tl1 = (i + 1) * cols;
    const bl0 = gridCount + tl0;
    const bl1 = gridCount + tl1;
    indices.push(tl0, tl1, bl1, tl0, bl1, bl0);

    const tr0 = i * cols + widthSteps;
    const tr1 = (i + 1) * cols + widthSteps;
    const br0 = gridCount + tr0;
    const br1 = gridCount + tr1;
    indices.push(tr0, br1, tr1, tr0, br0, br1);
  }

  // Start cap (i = 0, inside paper block) & V-notch tail cap (i = lengthSteps)
  for (let j = 0; j < widthSteps; j++) {
    const ts0 = j;
    const ts1 = j + 1;
    const bs0 = gridCount + ts0;
    const bs1 = gridCount + ts1;
    indices.push(ts0, bs1, ts1, ts0, bs0, bs1);

    const te0 = lengthSteps * cols + j;
    const te1 = te0 + 1;
    const be0 = gridCount + te0;
    const be1 = gridCount + te1;
    indices.push(te0, te1, be1, te0, be1, be0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);

  // Convert to non-indexed so hard crease normals along edges/V-notch stay crisp
  const crispGeo = geo.toNonIndexed();
  crispGeo.computeVertexNormals();
  geo.dispose();

  return new THREE.Mesh(crispGeo, ribbonMat);
}

/**
 * Builds and returns the complete Linen-Bound Hardcover Study Notebook
 * with continuous woven bookmark ribbon, resting flat at y = 0.000.
 * Scale: 1 unit = 10 cm (width 1.12, depth 1.54, height 0.135).
 */
export function createStudyNotebook() {
  const group = new THREE.Group();
  group.name = "studyNotebook";

  // 1. Procedural PBR Textures & Materials
  const clothTextures = createLinenTextures({
    topCoverFrame: false,
    repeatX: 2.8,
    repeatY: 3.8,
    threadsAcross: 110,
    threadsDown: 110,
    seed: 104729,
  });

  const topClothTextures = createLinenTextures({
    topCoverFrame: true,
    repeatX: 1,
    repeatY: 1,
    threadsAcross: 290,
    threadsDown: 420,
    seed: 104729,
  });

  const clothBaseMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: clothTextures.map,
    bumpMap: clothTextures.bumpMap,
    bumpScale: 0.004,
    roughnessMap: clothTextures.roughnessMap,
    roughness: 0.78,
    metalness: 0.0,
    sheen: 0.25,
    sheenRoughness: 0.85,
    sheenColor: new THREE.Color(0x52645e),
  });

  const topCoverMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: topClothTextures.map,
    bumpMap: topClothTextures.bumpMap,
    bumpScale: 0.0045,
    roughnessMap: topClothTextures.roughnessMap,
    roughness: 0.78,
    metalness: 0.0,
    sheen: 0.25,
    sheenRoughness: 0.85,
    sheenColor: new THREE.Color(0x52645e),
  });

  const paperTextures = createPaperEdgeTextures();
  const paperMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: paperTextures.map,
    bumpMap: paperTextures.bumpMap,
    bumpScale: 0.003,
    roughnessMap: paperTextures.roughnessMap,
    roughness: 0.88,
    metalness: 0.0,
  });

  const ribbonTextures = createRibbonTextures();
  const ribbonMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: ribbonTextures.map,
    bumpMap: ribbonTextures.bumpMap,
    bumpScale: 0.0025,
    roughnessMap: ribbonTextures.roughnessMap,
    roughness: 0.72,
    metalness: 0.0,
    sheen: 0.4,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color(0xa63a3b),
  });

  // 2. Hardcover Shell: Bottom Board, Top Board, Rounded Cloth Spine
  const bevel = 0.002;
  const boardCoreDepth = 0.016 - 2 * bevel; // 0.012 -> total thickness 0.016
  const boardShape = createCoverBoardShape(
    -0.493, // expands via bevel to -0.495
    0.558,  // expands via bevel to +0.560
    0.768,  // expands via bevel to +-0.770
    0.033   // expands via bevel to r = 0.035
  );

  const boardExtrudeOpts = {
    depth: boardCoreDepth,
    steps: 1,
    curveSegments: 18,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
  };

  // Bottom cover board (y = 0.000..0.016)
  const bottomBoardGeo = new THREE.ExtrudeGeometry(boardShape, boardExtrudeOpts);
  bottomBoardGeo.rotateX(-Math.PI / 2);
  bottomBoardGeo.translate(0, bevel, 0);
  normalizeCoverBoardUVs(bottomBoardGeo, -0.495, 0.56, -0.77, 0.77);
  const bottomBoardMesh = new THREE.Mesh(bottomBoardGeo, clothBaseMat);
  bottomBoardMesh.name = "bottomCoverBoard";
  group.add(bottomBoardMesh);

  // Top cover board (y = 0.119..0.135) with subtle blind-debossed border frame
  const topBoardGeo = new THREE.ExtrudeGeometry(boardShape, boardExtrudeOpts);
  topBoardGeo.rotateX(-Math.PI / 2);
  topBoardGeo.translate(0, 0.119 + bevel, 0);
  normalizeCoverBoardUVs(topBoardGeo, -0.495, 0.56, -0.77, 0.77);
  const topBoardMesh = new THREE.Mesh(topBoardGeo, topCoverMat);
  topBoardMesh.name = "topCoverBoard";
  group.add(topBoardMesh);

  // Rounded cloth spine on -X (x ≈ -0.56) with French-groove hinge indentation
  const spineGeo = createSpineGeometry();
  const spineMesh = new THREE.Mesh(spineGeo, clothBaseMat);
  spineMesh.name = "clothSpine";
  group.add(spineMesh);

  // 3. Tiny Gold-Foil Emblem on Top Cover
  const emblemGroup = createGoldFoilEmblem();
  emblemGroup.name = "goldFoilEmblem";
  group.add(emblemGroup);

  // 4. Archival Cream Paper Block + Endpapers & Head/Tail Bands
  const paperBlockGeo = createPaperBlockGeometry();
  const paperBlockMesh = new THREE.Mesh(paperBlockGeo, paperMat);
  paperBlockMesh.name = "paperBlock";
  group.add(paperBlockMesh);

  const endpaperMat = new THREE.MeshStandardMaterial({
    color: 0xebe1cf,
    roughness: 0.9,
    metalness: 0.0,
  });
  const interiorTrim = createInteriorTrimGroup(endpaperMat);
  interiorTrim.name = "interiorTrim";
  group.add(interiorTrim);

  // 5. Continuous Woven Bookmark Ribbon
  const ribbonMesh = createBookmarkRibbon(ribbonMat);
  ribbonMesh.name = "bookmarkRibbon";
  group.add(ribbonMesh);

  // Enable shadow casting & receiving on every mesh
  group.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  return group;
}

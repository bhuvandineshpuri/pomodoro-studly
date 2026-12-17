import * as THREE from "three";

export const DESK_PAD_TOP_Y = 0.008;

const DESK_WIDTH = 11.0;
const DESK_DEPTH = 7.0;
const DESK_THICKNESS = 0.24;
const DESK_BEVEL = 0.02;
const DESK_CORNER_RADIUS = 0.02;

const PAD_WIDTH = 4.6;
const PAD_DEPTH = 2.7;
const PAD_THICKNESS = DESK_PAD_TOP_Y;
const PAD_CORNER_RADIUS = 0.14;
const PAD_BEVEL_SIZE = 0.004;
const PAD_BEVEL_THICKNESS = 0.002;
const PAD_STITCH_INSET = 0.045;
const PAD_CENTER_Z = 0.05;

const TEX_SIZE = 1024;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function createRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix, iy, seed) {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) | 0;
  h = Math.imul(h, 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function noise2(x, y, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);

  return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
}

function fbm2(x, y, seed, octaves = 3) {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    value += amp * noise2(x * freq, y * freq, seed + i * 97);
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return value / norm;
}

function createRoundedRectShape(width, height, radius) {
  const hw = width / 2;
  const hh = height / 2;
  const r = Math.min(radius, hw, hh);
  const shape = new THREE.Shape();

  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.absarc(hw - r, -hh + r, r, -Math.PI / 2, 0, false);
  shape.lineTo(hw, hh - r);
  shape.absarc(hw - r, hh - r, r, 0, Math.PI / 2, false);
  shape.lineTo(-hw + r, hh);
  shape.absarc(-hw + r, hh - r, r, Math.PI / 2, Math.PI, false);
  shape.lineTo(-hw, -hh + r);
  shape.absarc(-hw + r, -hh + r, r, Math.PI, Math.PI * 1.5, false);

  return shape;
}

/**
 * Rebuilds smooth C1-continuous bevel normals and distortion-free wrap UVs
 * on a horizontally-oriented ExtrudeGeometry slab.
 */
function applyBevelNormalsAndWrapUVs(geometry, {
  width,
  depth,
  cornerRadius,
  bevelSize,
  bevelThickness,
  yTopFlat,
  yBotFlat,
}) {
  const pos = geometry.attributes.position;
  const norm = geometry.attributes.normal;
  const uv = geometry.attributes.uv;

  const innerHalfX = width / 2 - bevelSize - cornerRadius;
  const innerHalfZ = depth / 2 - bevelSize - cornerRadius;
  const yTopInner = yTopFlat - bevelThickness;
  const yBotInner = yBotFlat + bevelThickness;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    const sx = clamp(x, -innerHalfX, innerHalfX);
    const sz = clamp(z, -innerHalfZ, innerHalfZ);
    const dx = x - sx;
    const dz = z - sz;
    const d = Math.hypot(dx, dz);
    const horiz = Math.max(0, d - cornerRadius);

    let nx = 0;
    let ny = 0;
    let nz = 0;

    if (y >= yTopFlat - 1e-5 && horiz <= 1e-4) {
      ny = 1;
    } else if (y <= yBotFlat + 1e-5 && horiz <= 1e-4) {
      ny = -1;
    } else {
      const sy = clamp(y, yBotInner, yTopInner);
      const vert = y - sy;
      const ux = d > 1e-8 ? dx / d : 0;
      const uz = d > 1e-8 ? dz / d : 0;
      nx = ux * horiz;
      ny = vert;
      nz = uz * horiz;
      const len = Math.hypot(nx, ny, nz);
      if (len > 1e-8) {
        nx /= len;
        ny /= len;
        nz /= len;
      } else {
        ny = 1;
      }
    }

    norm.setXYZ(i, nx, ny, nz);

    const uBase = (x + width / 2) / width;
    const vBase = 1 - (z + depth / 2) / depth;
    const drop = Math.max(0, yTopFlat - y);
    const u = uBase - Math.sign(x) * Math.abs(nx) * (drop / width);
    const v = vBase + Math.sign(z) * Math.abs(nz) * (drop / depth);
    uv.setXY(i, u, v);
  }

  norm.needsUpdate = true;
  uv.needsUpdate = true;
}

function makeCanvas(size = TEX_SIZE) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  return canvas;
}

function createWalnutTextures() {
  const colorCanvas = makeCanvas(TEX_SIZE);
  const roughCanvas = makeCanvas(TEX_SIZE);
  const bumpCanvas = makeCanvas(TEX_SIZE);

  const colorCtx = colorCanvas.getContext("2d");
  const roughCtx = roughCanvas.getContext("2d");
  const bumpCtx = bumpCanvas.getContext("2d");

  const colorImg = colorCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const roughImg = roughCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const bumpImg = bumpCtx.createImageData(TEX_SIZE, TEX_SIZE);

  const cData = colorImg.data;
  const rData = roughImg.data;
  const bData = bumpImg.data;

  // Four wide solid American walnut boards spanning the 7.0 depth (~17.5 cm each)
  const plankWeights = [246, 268, 258, 252];
  const plankTops = [];
  const plankHeights = [];
  let cursor = 0;
  for (let i = 0; i < plankWeights.length; i++) {
    plankTops.push(cursor);
    plankHeights.push(plankWeights[i]);
    cursor += plankWeights[i];
  }

  const rng = createRng(4109);
  const planks = [
    {
      seed: 1011,
      xShift: 1.3 + rng() * 2.0,
      archScale: 0.45,
      archOffset: -0.35,
      toneGain: 0.97,
      warmShift: -0.025,
      ringFreq: 8.5,
      tilt: 0.012,
    },
    {
      seed: 1427,
      xShift: 4.1 + rng() * 2.0,
      archScale: 0.95,
      archOffset: 0.18,
      toneGain: 1.02,
      warmShift: 0.02,
      ringFreq: 10.5,
      tilt: -0.008,
    },
    {
      seed: 1873,
      xShift: 7.4 + rng() * 2.0,
      archScale: 1.15,
      archOffset: -0.14,
      toneGain: 0.99,
      warmShift: 0.032,
      ringFreq: 9.2,
      tilt: 0.009,
    },
    {
      seed: 2309,
      xShift: 2.8 + rng() * 2.0,
      archScale: 0.72,
      archOffset: 0.28,
      toneGain: 1.03,
      warmShift: -0.015,
      ringFreq: 11.0,
      tilt: -0.011,
    },
  ];

  // Subtle oiled American walnut palette: heartwood #3b2518 to earlywood #4b3222 (soft warm highlights #543927)
  const darkR = 54, darkG = 33, darkB = 22;   // subtle deep latewood (#362116)
  const midR = 62, midG = 39, midB = 26;     // rich heartwood (#3b2518 / #3e271a)
  const lightR = 78, lightG = 52, lightB = 36; // warm oiled earlywood (#4b3222 - #4e3424)

  let plankIndex = 0;
  for (let py = 0; py < TEX_SIZE; py++) {
    while (
      plankIndex < planks.length - 1 &&
      py >= plankTops[plankIndex] + plankHeights[plankIndex]
    ) {
      plankIndex++;
    }

    const pTop = plankTops[plankIndex];
    const pHeight = plankHeights[plankIndex];
    const plank = planks[plankIndex];
    const localY = (py - pTop) / pHeight; // [0, 1] inside board
    const ny = (localY - 0.5) * 2.0 - plank.archOffset;

    // Ultra-subtle matched glue joint at board boundaries
    const distToSeam = Math.min(py - pTop, pTop + pHeight - 1 - py);
    const seamMask = distToSeam <= 1 && py > 1 && py < TEX_SIZE - 2
      ? (distToSeam === 0 ? 1.0 : 0.45)
      : 0.0;

    for (let px = 0; px < TEX_SIZE; px++) {
      const u = px / TEX_SIZE;

      const gx = u + plank.xShift;
      const gy = localY + plank.tilt * u;

      // Multi-scale organic grain flow & irregular cathedral-arch distortion
      const flowLow = fbm2(gx * 1.15, gy * 1.9, plank.seed, 3) - 0.5;
      const flowMid = fbm2(gx * 3.4, gy * 6.8, plank.seed + 53, 2) - 0.5;
      const warpFine = noise2(gx * 14.0, gy * 34.0, plank.seed + 97) - 0.5;

      // Broad irregular cathedral arches rather than uniform stripes
      const cathedralX = Math.sin((gx * 0.92 + flowLow * 0.75) * Math.PI);
      const radialDist = Math.hypot(
        (ny + flowLow * 0.85 + flowMid * 0.24) * 1.15,
        cathedralX * 0.42 * plank.archScale,
      );

      // Modulate ring spacing organically so bands widen and narrow naturally
      const spacingMod = 0.78 + 0.44 * fbm2(gx * 1.8, gy * 3.1, plank.seed + 149, 2);
      const ringCoord = radialDist * plank.ringFreq * spacingMod + warpFine * 0.95;

      // Soft, natural growth-ring profile (no harsh zebra contrast)
      const ringWave = 0.5 + 0.5 * Math.sin(ringCoord + 0.35 * Math.sin(ringCoord * 0.5));
      const ringBand = smoothstep(0.08, 0.92, ringWave);

      // Broad tonal clouds across the board + fine longitudinal wood fiber texture
      const broadMottle = fbm2(gx * 1.9, gy * 2.4, plank.seed + 211, 3);
      const fiberStreak = noise2(gx * 18.0 + flowLow * 2.0, gy * 150.0 + flowMid * 1.5, plank.seed + 277);
      const microFiber = noise2(gx * 42.0, gy * 320.0, plank.seed + 313);

      // Multi-scale organic walnut vessel pores following the warped grain
      const poreWarpX = gx * 26.0 + flowLow * 3.2;
      const poreWarpY = gy * 220.0 + flowLow * 16.0 + flowMid * 5.0;
      const poreFine = noise2(poreWarpX, poreWarpY, plank.seed + 389);
      const poreMed = noise2(gx * 11.0 + flowLow * 1.5, gy * 95.0, plank.seed + 443);
      const porePatch = fbm2(gx * 3.6, gy * 12.0, plank.seed + 503, 2);
      const poreScore = poreFine * 0.58 + poreMed * 0.26 + porePatch * 0.16;
      const latewoodBias = (1.0 - ringBand) * 0.08;
      const poreStrength = smoothstep(0.67, 0.86, poreScore + latewoodBias);

      // Blend gently: broad organic variation dominates, rings weave softly through it
      const woodMix = clamp(
        broadMottle * 0.50 + ringBand * 0.36 + (fiberStreak - 0.5) * 0.16 + (microFiber - 0.5) * 0.08,
        0,
        1,
      );

      let r, g, b;
      if (woodMix < 0.48) {
        const t = woodMix / 0.48;
        r = lerp(darkR, midR, t);
        g = lerp(darkG, midG, t);
        b = lerp(darkB, midB, t);
      } else {
        const t = (woodMix - 0.48) / 0.52;
        r = lerp(midR, lightR, t);
        g = lerp(midG, lightG, t);
        b = lerp(midB, lightB, t);
      }

      // Very gentle board-to-board warmth & value variation
      const gain = plank.toneGain * (0.96 + broadMottle * 0.08);
      r = r * gain * (1 + plank.warmShift * 0.55);
      g = g * gain;
      b = b * gain * (1 - plank.warmShift * 0.45);

      // Subtle dark vessel pores & whisper-thin board seam
      const poreDarken = 1.0 - poreStrength * 0.28;
      const seamDarken = 1.0 - seamMask * 0.09;
      const totalDarken = poreDarken * seamDarken;

      const idx = (py * TEX_SIZE + px) * 4;
      cData[idx] = clamp(Math.round(r * totalDarken), 0, 255);
      cData[idx + 1] = clamp(Math.round(g * totalDarken), 0, 255);
      cData[idx + 2] = clamp(Math.round(b * totalDarken), 0, 255);
      cData[idx + 3] = 255;

      // Hand-rubbed satin-matte oiled wood roughness: 0.60 (oiled grain) to 0.78 (open pores & seams)
      const baseRough = lerp(0.67, 0.60, woodMix);
      const fiberRough = (1.0 - fiberStreak) * 0.035;
      const poreRough = poreStrength * 0.12 + seamMask * 0.05;
      const roughVal = clamp(baseRough + fiberRough + poreRough, 0.60, 0.78);
      const roughByte = Math.round(roughVal * 255);

      rData[idx] = roughByte;
      rData[idx + 1] = roughByte;
      rData[idx + 2] = roughByte;
      rData[idx + 3] = 255;

      // Crisp fine longitudinal pore & subtle fiber relief
      const bumpFloat =
        0.70 +
        (ringBand - 0.5) * 0.04 +
        (fiberStreak - 0.5) * 0.10 +
        (microFiber - 0.5) * 0.06 -
        poreStrength * 0.42 -
        seamMask * 0.14;
      const bumpByte = clamp(Math.round(bumpFloat * 255), 0, 255);

      bData[idx] = bumpByte;
      bData[idx + 1] = bumpByte;
      bData[idx + 2] = bumpByte;
      bData[idx + 3] = 255;
    }
  }

  colorCtx.putImageData(colorImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);

  const colorMap = new THREE.CanvasTexture(colorCanvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.wrapS = THREE.RepeatWrapping;
  colorMap.wrapT = THREE.RepeatWrapping;
  colorMap.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 8;

  return { colorMap, roughnessMap, bumpMap };
}

/**
 * Computes signed distance to a rounded rectangle centered at (0, 0)
 * in world units so insets & corner radii stay geometrically true despite
 * non-square 4.6 x 2.7 aspect ratio.
 */
function sdRoundedBox(x, z, halfW, halfD, radius) {
  const qx = Math.abs(x) - (halfW - radius);
  const qz = Math.abs(z) - (halfD - radius);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - radius;
}

/**
 * Samples points parameterized by exact world arc length along a rounded rectangle,
 * returning { x, z, tx, tz, nx, nz } for uniform stitch spacing around corners.
 */
function sampleRoundedRectPerimeter(halfW, halfD, radius) {
  const r = Math.min(radius, halfW, halfD);
  const straightX = Math.max(0, (halfW - r) * 2);
  const straightZ = Math.max(0, (halfD - r) * 2);
  const arcLen = (Math.PI / 2) * r;
  const totalLen = 2 * straightX + 2 * straightZ + 4 * arcLen;

  const segments = [
    { type: "line", len: straightX, x0: -(halfW - r), z0: halfD, x1: halfW - r, z1: halfD },
    { type: "arc", len: arcLen, cx: halfW - r, cz: halfD - r, a0: Math.PI / 2, a1: 0 },
    { type: "line", len: straightZ, x0: halfW, z0: halfD - r, x1: halfW, z1: -(halfD - r) },
    { type: "arc", len: arcLen, cx: halfW - r, cz: -(halfD - r), a0: 0, a1: -Math.PI / 2 },
    { type: "line", len: straightX, x0: halfW - r, z0: -halfD, x1: -(halfW - r), z1: -halfD },
    { type: "arc", len: arcLen, cx: -(halfW - r), cz: -(halfD - r), a0: -Math.PI / 2, a1: -Math.PI },
    { type: "line", len: straightZ, x0: -halfW, z0: -(halfD - r), x1: -halfW, z1: halfD - r },
    { type: "arc", len: arcLen, cx: -(halfW - r), cz: halfD - r, a0: Math.PI, a1: Math.PI / 2 },
  ];

  function at(s) {
    let d = ((s % totalLen) + totalLen) % totalLen;
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (d <= seg.len || i === segments.length - 1) {
        const t = seg.len > 0 ? clamp(d / seg.len, 0, 1) : 0;
        if (seg.type === "line") {
          const x = lerp(seg.x0, seg.x1, t);
          const z = lerp(seg.z0, seg.z1, t);
          const dx = seg.x1 - seg.x0;
          const dz = seg.z1 - seg.z0;
          const inv = 1 / (Math.hypot(dx, dz) || 1);
          const tx = dx * inv;
          const tz = dz * inv;
          return { x, z, tx, tz, nx: -tz, nz: tx };
        }
        const a = lerp(seg.a0, seg.a1, t);
        const x = seg.cx + Math.cos(a) * r;
        const z = seg.cz + Math.sin(a) * r;
        // Clockwise traversal around rounded rect
        const tx = Math.sin(a);
        const tz = -Math.cos(a);
        return { x, z, tx, tz, nx: Math.cos(a), nz: Math.sin(a) };
      }
      d -= seg.len;
    }
    return { x: 0, z: halfD, tx: 1, tz: 0, nx: 0, nz: 1 };
  }

  return { totalLen, at };
}

function createWoolFeltTextures() {
  const colorCanvas = makeCanvas(TEX_SIZE);
  const roughCanvas = makeCanvas(TEX_SIZE);
  const bumpCanvas = makeCanvas(TEX_SIZE);

  const colorCtx = colorCanvas.getContext("2d");
  const roughCtx = roughCanvas.getContext("2d");
  const bumpCtx = bumpCanvas.getContext("2d");

  const colorImg = colorCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const roughImg = roughCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const bumpImg = bumpCtx.createImageData(TEX_SIZE, TEX_SIZE);

  const cData = colorImg.data;
  const rData = roughImg.data;
  const bData = bumpImg.data;

  // Aspect-corrected world scale so felt weave & fibers are isotropic on the 4.6 x 2.7 pad
  const aspectX = PAD_WIDTH / PAD_DEPTH;
  const stitchHalfW = PAD_WIDTH / 2 - PAD_STITCH_INSET;
  const stitchHalfD = PAD_DEPTH / 2 - PAD_STITCH_INSET;
  const stitchRadius = PAD_CORNER_RADIUS - PAD_STITCH_INSET;

  // Subtle blind-debossed corner badge in the front-right interior corner
  const badgeCenterX = PAD_WIDTH / 2 - 0.34;
  const badgeCenterZ = PAD_DEPTH / 2 - 0.19;
  const badgeHalfW = 0.17;
  const badgeHalfD = 0.055;
  const badgeRadius = 0.022;

  for (let py = 0; py < TEX_SIZE; py++) {
    const vNorm = py / TEX_SIZE;
    const wz = (vNorm - 0.5) * PAD_DEPTH;

    for (let px = 0; px < TEX_SIZE; px++) {
      const uNorm = px / TEX_SIZE;
      const wx = (uNorm - 0.5) * PAD_WIDTH;

      // Multi-scale heather wool cloud around #2b2d30 (43, 45, 48)
      const cloud = fbm2(uNorm * 14 * aspectX, vNorm * 14, 701, 3);
      const midFleck = noise2(uNorm * 88 * aspectX, vNorm * 88, 823);
      const microGrain = hash2(px, py, 911);

      // Subtle pressed-wool woven cross-hatch (~1.1 mm pitch)
      const wxRot = wx * 0.998 + wz * 0.052;
      const wzRot = -wx * 0.052 + wz * 0.998;
      const weaveX = 0.5 + 0.5 * Math.sin(wxRot * 520.0);
      const weaveZ = 0.5 + 0.5 * Math.sin(wzRot * 520.0);
      const weave = 0.5 * weaveX + 0.5 * weaveZ;

      // Base warm heather charcoal-slate (#2b2d30) with subtle warm taupe modulation
      let r = 43 + (cloud - 0.5) * 9 + (midFleck - 0.5) * 10 + (microGrain - 0.5) * 6;
      let g = 45 + (cloud - 0.5) * 8.5 + (midFleck - 0.5) * 9.5 + (microGrain - 0.5) * 6;
      let b = 48 + (cloud - 0.5) * 8 + (midFleck - 0.5) * 9 + (microGrain - 0.5) * 6;

      // Subtle warm taupe fleck variation (#3a3632 influence)
      const warmFleck = smoothstep(0.68, 0.95, noise2(uNorm * 55 * aspectX, vNorm * 55, 1013));
      r = lerp(r, 56, warmFleck * 0.35);
      g = lerp(g, 52, warmFleck * 0.35);
      b = lerp(b, 48, warmFleck * 0.35);

      // Recessed stitched perimeter channel (inset 0.045 from mat perimeter)
      const sdStitch = sdRoundedBox(wx, wz, stitchHalfW, stitchHalfD, stitchRadius);
      const groove = 1.0 - smoothstep(0.0, 0.0085, Math.abs(sdStitch));

      // Subtle debossed corner detail (flat <= 0.008, purely recessed relief & tone)
      const sdBadge = sdRoundedBox(
        wx - badgeCenterX,
        wz - badgeCenterZ,
        badgeHalfW,
        badgeHalfD,
        badgeRadius,
      );
      const badgeInterior = 1.0 - smoothstep(-0.002, 0.002, sdBadge);
      const badgeBorderGroove = 1.0 - smoothstep(0.0, 0.0055, Math.abs(sdBadge));

      const aoShade = 1.0 - groove * 0.28 - badgeBorderGroove * 0.24 - badgeInterior * 0.06;
      r *= aoShade;
      g *= aoShade;
      b *= aoShade;

      // Slightly warmer pressed felt/nubuck tone inside the corner detail
      r = lerp(r, r + 4.5, badgeInterior * 0.6);
      g = lerp(g, g + 2.5, badgeInterior * 0.6);

      const idx = (py * TEX_SIZE + px) * 4;
      cData[idx] = clamp(Math.round(r), 0, 255);
      cData[idx + 1] = clamp(Math.round(g), 0, 255);
      cData[idx + 2] = clamp(Math.round(b), 0, 255);
      cData[idx + 3] = 255;

      // Roughness map (multiplied by material.roughness = 0.88 -> ~0.82 to 0.92 felt range)
      const roughVal = clamp(
        0.95 + (weave - 0.5) * 0.06 + (microGrain - 0.5) * 0.05 - badgeInterior * 0.16,
        0.72,
        1.0,
      );
      const roughByte = Math.round(roughVal * 255);
      rData[idx] = roughByte;
      rData[idx + 1] = roughByte;
      rData[idx + 2] = roughByte;
      rData[idx + 3] = 255;

      // Bump map: pressed weave + recessed stitch groove + recessed corner deboss
      const bumpVal = clamp(
        0.64 +
          (weave - 0.5) * 0.16 +
          (midFleck - 0.5) * 0.12 +
          (microGrain - 0.5) * 0.08 -
          groove * 0.42 -
          badgeBorderGroove * 0.34 -
          badgeInterior * 0.09,
        0,
        1,
      );
      const bumpByte = Math.round(bumpVal * 255);
      bData[idx] = bumpByte;
      bData[idx + 1] = bumpByte;
      bData[idx + 2] = bumpByte;
      bData[idx + 3] = 255;
    }
  }

  colorCtx.putImageData(colorImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);

  // Layer thousands of fine multi-tone wool fibers onto color & bump canvases
  const rng = createRng(8842);
  const fiberColors = [
    "rgba(53, 56, 60, 0.42)", // #35383c heather slate fleck
    "rgba(34, 36, 38, 0.46)", // #222426 deep charcoal fiber
    "rgba(58, 54, 50, 0.38)", // #3a3632 warm taupe-charcoal fleck
    "rgba(66, 69, 74, 0.24)", // fine silvery merino guard hair
  ];

  const pxPerUnitX = TEX_SIZE / PAD_WIDTH;
  const pxPerUnitZ = TEX_SIZE / PAD_DEPTH;

  colorCtx.lineCap = "round";
  bumpCtx.lineCap = "round";

  const fiberCount = 26000;
  for (let i = 0; i < fiberCount; i++) {
    const cx = rng() * TEX_SIZE;
    const cy = rng() * TEX_SIZE;
    const angle = rng() * Math.PI * 2;
    const worldLen = 0.012 + rng() * 0.026; // ~1.2 to 3.8 mm wool fibers
    const dx = Math.cos(angle) * worldLen * pxPerUnitX;
    const dy = Math.sin(angle) * worldLen * pxPerUnitZ;
    const bend = (rng() - 0.5) * 3.2;
    const mx = cx + dx * 0.5 - Math.sin(angle) * bend;
    const my = cy + dy * 0.5 + Math.cos(angle) * bend;

    const toneIdx = Math.floor(rng() * fiberColors.length);
    const width = 0.6 + rng() * 0.85;

    colorCtx.strokeStyle = fiberColors[toneIdx];
    colorCtx.lineWidth = width;
    colorCtx.beginPath();
    colorCtx.moveTo(cx, cy);
    colorCtx.quadraticCurveTo(mx, my, cx + dx, cy + dy);
    colorCtx.stroke();

    if ((i & 1) === 0) {
      const raised = toneIdx !== 1;
      bumpCtx.strokeStyle = raised ? "rgba(210, 210, 210, 0.14)" : "rgba(95, 95, 95, 0.14)";
      bumpCtx.lineWidth = width * 0.9;
      bumpCtx.beginPath();
      bumpCtx.moveTo(cx, cy);
      bumpCtx.quadraticCurveTo(mx, my, cx + dx, cy + dy);
      bumpCtx.stroke();
    }
  }

  // Draw crisp waxed-thread perimeter stitching inside the 0.045 inset groove
  const perimeter = sampleRoundedRectPerimeter(stitchHalfW, stitchHalfD, stitchRadius);
  const stitchPitch = 0.052; // 5.2 mm center-to-center
  const stitchLen = 0.032; // 3.2 mm thread length
  const stitchCount = Math.floor(perimeter.totalLen / stitchPitch);
  const actualPitch = perimeter.totalLen / stitchCount;

  const toCanvasX = (wx) => (wx / PAD_WIDTH + 0.5) * TEX_SIZE;
  const toCanvasY = (wz) => (wz / PAD_DEPTH + 0.5) * TEX_SIZE;

  for (let i = 0; i < stitchCount; i++) {
    const sCenter = (i + 0.5) * actualPitch;
    const p0 = perimeter.at(sCenter - stitchLen * 0.5);
    const p1 = perimeter.at(sCenter + stitchLen * 0.5);

    const x0 = toCanvasX(p0.x);
    const y0 = toCanvasY(p0.z);
    const x1 = toCanvasX(p1.x);
    const y1 = toCanvasY(p1.z);

    // Subtle recessed needle puncture at each end
    colorCtx.fillStyle = "rgba(18, 19, 21, 0.72)";
    colorCtx.beginPath();
    colorCtx.arc(x0, y0, 1.35, 0, Math.PI * 2);
    colorCtx.arc(x1, y1, 1.35, 0, Math.PI * 2);
    colorCtx.fill();

    // Thread shadow base
    colorCtx.strokeStyle = "rgba(22, 23, 26, 0.85)";
    colorCtx.lineWidth = 2.6;
    colorCtx.beginPath();
    colorCtx.moveTo(x0, y0);
    colorCtx.lineTo(x1, y1);
    colorCtx.stroke();

    // Raised thread crest (warm charcoal-taupe waxed polyester thread)
    colorCtx.strokeStyle = "rgba(78, 76, 73, 0.92)";
    colorCtx.lineWidth = 1.45;
    colorCtx.beginPath();
    colorCtx.moveTo(x0, y0);
    colorCtx.lineTo(x1, y1);
    colorCtx.stroke();

    // Thread crest in bumpMap and slightly smoother waxed-thread roughness
    bumpCtx.strokeStyle = "rgba(235, 235, 235, 0.85)";
    bumpCtx.lineWidth = 1.9;
    bumpCtx.beginPath();
    bumpCtx.moveTo(x0, y0);
    bumpCtx.lineTo(x1, y1);
    bumpCtx.stroke();

    roughCtx.strokeStyle = "rgba(165, 165, 165, 0.85)";
    roughCtx.lineWidth = 2.0;
    roughCtx.beginPath();
    roughCtx.moveTo(x0, y0);
    roughCtx.lineTo(x1, y1);
    roughCtx.stroke();
  }

  // Subtle corner stitch accents along the debossed corner patch
  const badgePerimeter = sampleRoundedRectPerimeter(
    badgeHalfW - 0.014,
    badgeHalfD - 0.014,
    Math.max(0.008, badgeRadius - 0.014),
  );
  const badgeStitchPitch = 0.036;
  const badgeStitchLen = 0.021;
  const badgeStitchCount = Math.floor(badgePerimeter.totalLen / badgeStitchPitch);
  const actualBadgePitch = badgePerimeter.totalLen / badgeStitchCount;

  for (let i = 0; i < badgeStitchCount; i++) {
    const sCenter = (i + 0.5) * actualBadgePitch;
    const p0 = badgePerimeter.at(sCenter - badgeStitchLen * 0.5);
    const p1 = badgePerimeter.at(sCenter + badgeStitchLen * 0.5);

    const x0 = toCanvasX(badgeCenterX + p0.x);
    const y0 = toCanvasY(badgeCenterZ + p0.z);
    const x1 = toCanvasX(badgeCenterX + p1.x);
    const y1 = toCanvasY(badgeCenterZ + p1.z);

    colorCtx.strokeStyle = "rgba(68, 63, 58, 0.78)";
    colorCtx.lineWidth = 1.1;
    colorCtx.beginPath();
    colorCtx.moveTo(x0, y0);
    colorCtx.lineTo(x1, y1);
    colorCtx.stroke();

    bumpCtx.strokeStyle = "rgba(215, 215, 215, 0.65)";
    bumpCtx.lineWidth = 1.3;
    bumpCtx.beginPath();
    bumpCtx.moveTo(x0, y0);
    bumpCtx.lineTo(x1, y1);
    bumpCtx.stroke();
  }

  const colorMap = new THREE.CanvasTexture(colorCanvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.wrapS = THREE.ClampToEdgeWrapping;
  colorMap.wrapT = THREE.ClampToEdgeWrapping;
  colorMap.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.ClampToEdgeWrapping;
  roughnessMap.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.ClampToEdgeWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;
  bumpMap.anisotropy = 8;

  return { colorMap, roughnessMap, bumpMap };
}

function createWalnutDeskMesh() {
  const shape = createRoundedRectShape(
    DESK_WIDTH - 2 * DESK_BEVEL,
    DESK_DEPTH - 2 * DESK_BEVEL,
    DESK_CORNER_RADIUS,
  );

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: DESK_THICKNESS - 2 * DESK_BEVEL,
    bevelEnabled: true,
    bevelThickness: DESK_BEVEL,
    bevelSize: DESK_BEVEL,
    bevelSegments: 6,
    curveSegments: 12,
    steps: 1,
  });

  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, -(DESK_THICKNESS - DESK_BEVEL), 0);

  applyBevelNormalsAndWrapUVs(geometry, {
    width: DESK_WIDTH,
    depth: DESK_DEPTH,
    cornerRadius: DESK_CORNER_RADIUS,
    bevelSize: DESK_BEVEL,
    bevelThickness: DESK_BEVEL,
    yTopFlat: 0.0,
    yBotFlat: -DESK_THICKNESS,
  });

  const { colorMap, roughnessMap, bumpMap } = createWalnutTextures();

  const material = new THREE.MeshPhysicalMaterial({
    map: colorMap,
    roughnessMap,
    bumpMap,
    bumpScale: 0.004,
    roughness: 1.0,
    metalness: 0.0,
    ior: 1.5,
    specularIntensity: 0.42,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "walnutDesk";
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

function createDeskPadMesh() {
  const shapeRadius = PAD_CORNER_RADIUS - PAD_BEVEL_SIZE;
  const shape = createRoundedRectShape(
    PAD_WIDTH - 2 * PAD_BEVEL_SIZE,
    PAD_DEPTH - 2 * PAD_BEVEL_SIZE,
    shapeRadius,
  );

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: PAD_THICKNESS - 2 * PAD_BEVEL_THICKNESS,
    bevelEnabled: true,
    bevelThickness: PAD_BEVEL_THICKNESS,
    bevelSize: PAD_BEVEL_SIZE,
    bevelSegments: 4,
    curveSegments: 28,
    steps: 1,
  });

  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, PAD_BEVEL_THICKNESS, 0);

  applyBevelNormalsAndWrapUVs(geometry, {
    width: PAD_WIDTH,
    depth: PAD_DEPTH,
    cornerRadius: shapeRadius,
    bevelSize: PAD_BEVEL_SIZE,
    bevelThickness: PAD_BEVEL_THICKNESS,
    yTopFlat: DESK_PAD_TOP_Y,
    yBotFlat: 0.0,
  });

  const { colorMap, roughnessMap, bumpMap } = createWoolFeltTextures();

  const material = new THREE.MeshPhysicalMaterial({
    map: colorMap,
    roughnessMap,
    bumpMap,
    bumpScale: 0.0035,
    roughness: 0.88,
    metalness: 0.0,
    sheen: 0.35,
    sheenRoughness: 0.8,
    sheenColor: new THREE.Color(0x55585e),
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "deskPad";
  mesh.position.set(0, 0, PAD_CENTER_Z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function createDeskSurface() {
  const group = new THREE.Group();
  group.name = "deskSurface";

  const walnutDesk = createWalnutDeskMesh();
  const deskPad = createDeskPadMesh();

  group.add(walnutDesk, deskPad);
  return group;
}

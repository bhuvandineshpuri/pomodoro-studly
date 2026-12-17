import * as THREE from "three";
import * as BufferGeometryUtils from "three/addons/utils/BufferGeometryUtils.js";

/**
 * Deterministic 2D value noise in [0, 1] for subtle organic surface variation.
 */
function hash2(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothNoise(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x, y, octaves = 3) {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    val += amp * smoothNoise(x * freq, y * freq);
    freq *= 2.03;
    amp *= 0.5;
  }
  return val;
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * Welds normals across the u = 0 / u = 1 UV seam on a cylindrical grid
 * and averages pole vertex normals so there is zero visible shading crease.
 */
function smoothPeriodicGridNormals(geometry, radialSegments, ringCount, hasBottomPole, hasTopPole) {
  geometry.computeVertexNormals();
  const normAttr = geometry.attributes.normal;
  const stride = radialSegments + 1;
  const v = new THREE.Vector3();
  const v2 = new THREE.Vector3();

  for (let i = 0; i < ringCount; i++) {
    const rowStart = i * stride;
    v.fromBufferAttribute(normAttr, rowStart);
    v2.fromBufferAttribute(normAttr, rowStart + radialSegments);
    v.add(v2).normalize();
    normAttr.setXYZ(rowStart, v.x, v.y, v.z);
    normAttr.setXYZ(rowStart + radialSegments, v.x, v.y, v.z);
  }

  if (hasBottomPole) {
    for (let j = 0; j <= radialSegments; j++) {
      normAttr.setXYZ(j, 0, -1, 0);
    }
  }
  if (hasTopPole) {
    const topStart = (ringCount - 1) * stride;
    for (let j = 0; j <= radialSegments; j++) {
      normAttr.setXYZ(topStart + j, 0, 1, 0);
    }
  }
  normAttr.needsUpdate = true;
}

/**
 * Forces an explicit ring of vertices to share the exact mathematical surface normal
 * so upperDome and lowerShell meet with zero shading seam when pomodoroMix === 0.
 */
function setRingAnalyticalNormal(geometry, ringIndex, radialSegments, ny, nr) {
  const normAttr = geometry.attributes.normal;
  const stride = radialSegments + 1;
  const rowStart = ringIndex * stride;
  for (let j = 0; j <= radialSegments; j++) {
    const theta = (j / radialSegments) * Math.PI * 2;
    normAttr.setXYZ(rowStart + j, nr * Math.sin(theta), ny, nr * Math.cos(theta));
  }
  normAttr.needsUpdate = true;
}

/**
 * Builds an indexed closed BufferGeometry from a list of radial rings:
 * each ring is { r, y, v, deform(theta) => { r, y } }
 */
function buildTomatoLatheGrid(rings, radialSegments, options = {}) {
  const { hasBottomPole = false, hasTopPole = false } = options;
  const ringCount = rings.length;
  const stride = radialSegments + 1;
  const vertexCount = ringCount * stride;

  const positions = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);

  for (let i = 0; i < ringCount; i++) {
    const ring = rings[i];
    for (let j = 0; j <= radialSegments; j++) {
      const u = j / radialSegments;
      const theta = u * Math.PI * 2;
      const pt = ring.deform ? ring.deform(ring.r, ring.y, theta) : { r: ring.r, y: ring.y };
      const x = pt.r * Math.sin(theta);
      const z = pt.r * Math.cos(theta);

      const idx = i * stride + j;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = pt.y;
      positions[idx * 3 + 2] = z;

      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = ring.v;
    }
  }

  const indices = [];
  for (let i = 0; i < ringCount - 1; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * stride + j;
      const b = i * stride + (j + 1);
      const c = (i + 1) * stride + (j + 1);
      const d = (i + 1) * stride + j;
      indices.push(a, b, c);
      indices.push(a, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);

  smoothPeriodicGridNormals(geometry, radialSegments, ringCount, hasBottomPole, hasTopPole);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Generates realistic fresh vine-ripened tomato skin textures (color, roughness, bump)
 * for both lower and upper halves—100% seamless across the y=0.295 equator regardless of rotation—
 * plus a separate transparent RGBA dial overlay texture for smooth Pomodoro conversion.
 */
function createTomatoSkinAndDialTextures(dialSpec, upperVToY, lowerVToY) {
  const width = 1024;
  const height = 512;

  if (typeof document === "undefined") {
    const cTex = new THREE.DataTexture(new Uint8Array([212, 35, 21, 255]), 1, 1);
    cTex.colorSpace = THREE.SRGBColorSpace;
    cTex.needsUpdate = true;
    const sTex = new THREE.DataTexture(new Uint8Array([78, 78, 78, 255]), 1, 1);
    sTex.needsUpdate = true;
    const dTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
    dTex.colorSpace = THREE.SRGBColorSpace;
    dTex.needsUpdate = true;
    return {
      upperColorMap: cTex,
      upperRoughnessMap: sTex,
      upperBumpMap: sTex,
      lowerColorMap: cTex,
      lowerRoughnessMap: sTex,
      lowerBumpMap: sTex,
      dialOverlayMap: dTex,
    };
  }

  // Continuous organic tomato skin evaluator (100% seamless across y = 0.295)
  function sampleSkin(theta, yWorld, vNorm, isUpper) {
    // Fade directional mottling near the seam y=0.295 so rotation in tomato state never shows a seam
    const seamFade = smoothstep(0.015, 0.080, Math.abs(yWorld - 0.295));
    const nx = Math.cos(theta) * 3.8 + 4.1;
    const ny = Math.sin(theta) * 3.8 + 4.1;
    const mottle = (fbm(nx + yWorld * 3.2, ny - yWorld * 2.6, 3) - 0.5) * seamFade;
    const fineCell = fbm(Math.cos(theta) * 28.0 + 7.0, Math.sin(theta) * 28.0 + yWorld * 46.0, 2) - 0.5;
    const microDimple = fbm(Math.cos(theta) * 54.0 + 19.0, Math.sin(theta) * 54.0 + yWorld * 92.0, 2) - 0.5;

    // Deep vine-ripened scarlet-crimson (#bd1a0f to #d82414 matching real_tomato_ref.jpg)
    const bellyWarm = smoothstep(0.03, 0.34, yWorld) * (1 - 0.30 * smoothstep(0.46, 0.66, yWorld));
    let r = 178 + bellyWarm * 26 + mottle * 14;
    let g = 16 + bellyWarm * 10 + mottle * 7;
    let b = 10 + bellyWarm * 5 + mottle * 3;

    if (isUpper && vNorm > 0.04) {
      // Faint warm greenish-amber radial blush deep inside the stem basin
      const dimpleBlush = smoothstep(0.76, 0.98, vNorm);
      const blushWave = 0.7 + 0.3 * Math.cos(5 * theta + 0.4);
      const blushAmt = dimpleBlush * blushWave * 0.40;
      r = r * (1 - blushAmt) + 142 * blushAmt;
      g = g * (1 - blushAmt) + 106 * blushAmt;
      b = b * (1 - blushAmt) + 28 * blushAmt;

      // Subtle natural crease shading inside the top dimple
      const creaseWave = Math.pow(0.5 + 0.5 * Math.cos(5 * theta + 0.3), 1.8);
      const creaseShadow = smoothstep(0.56, 0.88, vNorm) * creaseWave * 0.14;
      r *= 1 - creaseShadow;
      g *= 1 - creaseShadow * 1.1;
      b *= 1 - creaseShadow * 1.1;
    } else if (!isUpper && vNorm < 0.12) {
      // Subtle dried blossom-end scar right at the bottom center dimple (y < 0.005)
      const scar = smoothstep(0.11, 0.02, vNorm);
      r = r * (1 - scar * 0.55) + 88 * scar * 0.55;
      g = g * (1 - scar * 0.55) + 60 * scar * 0.55;
      b = b * (1 - scar * 0.55) + 28 * scar * 0.55;
    }

    // Waxy skin roughness: ~0.26..0.35 (avg ~0.30)
    const rough = clamp(0.295 + fineCell * 0.055 + microDimple * 0.035, 0.24, 0.37);
    // Subtle waxy skin micro-dimpling bump around neutral 128
    const bump = clamp(128 + microDimple * 26 + fineCell * 12, 0, 255);

    return {
      r: clamp(Math.round(r), 0, 255),
      g: clamp(Math.round(g), 0, 255),
      b: clamp(Math.round(b), 0, 255),
      roughByte: clamp(Math.round(rough * 255), 0, 255),
      bumpByte: Math.round(bump),
    };
  }

  function buildSkinCanvases(isUpper) {
    const colorCanvas = document.createElement("canvas");
    colorCanvas.width = width;
    colorCanvas.height = height;
    const cCtx = colorCanvas.getContext("2d");

    const roughCanvas = document.createElement("canvas");
    roughCanvas.width = width;
    roughCanvas.height = height;
    const rCtx = roughCanvas.getContext("2d");

    const bumpCanvas = document.createElement("canvas");
    bumpCanvas.width = width;
    bumpCanvas.height = height;
    const bCtx = bumpCanvas.getContext("2d");

    const cImg = cCtx.createImageData(width, height);
    const rImg = rCtx.createImageData(width, height);
    const bImg = bCtx.createImageData(width, height);

    for (let py = 0; py < height; py++) {
      const v = 1 - py / (height - 1);
      const yWorld = isUpper ? upperVToY(v) : lowerVToY(v);
      for (let px = 0; px < width; px++) {
        const theta = (px / width) * Math.PI * 2;
        const s = sampleSkin(theta, yWorld, v, isUpper);
        const idx = (py * width + px) * 4;

        cImg.data[idx] = s.r;
        cImg.data[idx + 1] = s.g;
        cImg.data[idx + 2] = s.b;
        cImg.data[idx + 3] = 255;

        rImg.data[idx] = s.roughByte;
        rImg.data[idx + 1] = s.roughByte;
        rImg.data[idx + 2] = s.roughByte;
        rImg.data[idx + 3] = 255;

        bImg.data[idx] = s.bumpByte;
        bImg.data[idx + 1] = s.bumpByte;
        bImg.data[idx + 2] = s.bumpByte;
        bImg.data[idx + 3] = 255;
      }
    }

    cCtx.putImageData(cImg, 0, 0);
    rCtx.putImageData(rImg, 0, 0);
    bCtx.putImageData(bImg, 0, 0);

    // Paint delicate microscopic sub-skin golden-ochre flecks (circular radial dots, never blocky)
    const fleckCount = isUpper ? 90 : 50;
    const seedOffset = isUpper ? 13.7 : 71.3;
    for (let i = 0; i < fleckCount; i++) {
      const fx = hash2(i + seedOffset, 1.9) * width;
      const vFleck = isUpper
        ? 0.08 + hash2(i + seedOffset, 3.7) * 0.65
        : 0.14 + hash2(i + seedOffset, 3.7) * 0.72;
      const fy = (1 - vFleck) * height;
      const rad = 0.75 + hash2(i + seedOffset, 8.3) * 0.75;
      const alpha = 0.16 + hash2(i + seedOffset, 5.1) * 0.18;
      const grad = cCtx.createRadialGradient(fx, fy, 0, fx, fy, rad);
      grad.addColorStop(0, `rgba(246, 202, 108, ${alpha})`);
      grad.addColorStop(1, "rgba(246, 202, 108, 0)");
      cCtx.fillStyle = grad;
      cCtx.beginPath();
      cCtx.arc(fx, fy, rad, 0, Math.PI * 2);
      cCtx.fill();
    }

    return { colorCanvas, roughCanvas, bumpCanvas };
  }

  const upperSkin = buildSkinCanvases(true);
  const lowerSkin = buildSkinCanvases(false);

  // --- Dedicated Transparent Dial Overlay Canvas (2048 x 1024) ---
  const dW = 2048;
  const dH = 1024;
  const dialCanvas = document.createElement("canvas");
  dialCanvas.width = dW;
  dialCanvas.height = dH;
  const dCtx = dialCanvas.getContext("2d");
  dCtx.clearRect(0, 0, dW, dH);

  const {
    vTickBase,
    vTickMinorTop,
    vTickMajorTop,
    vNumCenter,
    pxPerUnitU,
    pxPerUnitV,
  } = dialSpec;

  const yTickBase = (1 - vTickBase) * dH;
  const yTickMinorTop = (1 - vTickMinorTop) * dH;
  const yTickMajorTop = (1 - vTickMajorTop) * dH;
  const yNumCenter = (1 - vNumCenter) * dH;
  const vOverU = pxPerUnitV / pxPerUnitU;

  dCtx.save();
  dCtx.fillStyle = "#f6f0e4";

  // 60 crisp minute ticks
  for (let m = 0; m < 60; m++) {
    const isMajor = m % 5 === 0;
    const tickW = (isMajor ? 0.0086 : 0.0050) * pxPerUnitU;
    const topY = isMajor ? yTickMajorTop : yTickMinorTop;
    const tickH = yTickBase - topY;
    const radius = tickW * 0.35;
    const positionsX = m === 0 ? [0, dW] : [(m / 60) * dW];
    for (const cx of positionsX) {
      dCtx.beginPath();
      dCtx.roundRect(cx - tickW * 0.5, topY, tickW, tickH, radius);
      dCtx.fill();
    }
  }

  // Geometric numerals 0, 5, ..., 55
  const fontSize = Math.round(0.045 * pxPerUnitU);
  dCtx.font = `700 ${fontSize}px "Avenir Next", "Futura", "Montserrat", "Helvetica Neue", Arial, sans-serif`;
  dCtx.textAlign = "center";
  dCtx.textBaseline = "middle";
  dCtx.strokeStyle = "#f6f0e4";
  dCtx.lineWidth = 0.8;

  for (let m = 0; m < 60; m += 5) {
    const label = String(m);
    const positionsX = m === 0 ? [0, dW] : [(m / 60) * dW];
    for (const cx of positionsX) {
      dCtx.save();
      dCtx.translate(cx, yNumCenter);
      dCtx.scale(1, vOverU);
      dCtx.strokeText(label, 0, 0);
      dCtx.fillText(label, 0, 0);
      dCtx.restore();
    }
  }
  dCtx.restore();

  function toTexture(canvas, isColor) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
  }

  return {
    upperColorMap: toTexture(upperSkin.colorCanvas, true),
    upperRoughnessMap: toTexture(upperSkin.roughCanvas, false),
    upperBumpMap: toTexture(upperSkin.bumpCanvas, false),
    lowerColorMap: toTexture(lowerSkin.colorCanvas, true),
    lowerRoughnessMap: toTexture(lowerSkin.roughCanvas, false),
    lowerBumpMap: toTexture(lowerSkin.bumpCanvas, false),
    dialOverlayMap: toTexture(dialCanvas, true),
  };
}

/**
 * Generates matte fuzzy botanical olive-sage green textures (#3f5722 -> #596e35 tips)
 * for the natural tomato calyx sepals and woody curved stem.
 */
function createBotanicalCalyxTextures() {
  const size = 512;

  if (typeof document === "undefined") {
    const cTex = new THREE.DataTexture(new Uint8Array([63, 87, 34, 255]), 1, 1);
    cTex.colorSpace = THREE.SRGBColorSpace;
    cTex.needsUpdate = true;
    const rTex = new THREE.DataTexture(new Uint8Array([194, 194, 194, 255]), 1, 1);
    rTex.needsUpdate = true;
    return { colorMap: cTex, roughnessMap: rTex, bumpMap: rTex };
  }

  const cCanvas = document.createElement("canvas");
  cCanvas.width = size;
  cCanvas.height = size;
  const cCtx = cCanvas.getContext("2d");

  const rCanvas = document.createElement("canvas");
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext("2d");

  const bCanvas = document.createElement("canvas");
  bCanvas.width = size;
  bCanvas.height = size;
  const bCtx = bCanvas.getContext("2d");

  const cImg = cCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);

  for (let py = 0; py < size; py++) {
    // v = 0 near collar root, v = 1 at dried olive tips / cut stem end
    const v = 1 - py / (size - 1);
    const tipFade = smoothstep(0.45, 0.96, v);
    for (let px = 0; px < size; px++) {
      const u = px / size;
      const fiber = fbm(u * 28, v * 7.5, 3) - 0.5;
      const fuzz = hash2(px * 1.37, py * 1.37) - 0.5;
      const idx = (py * size + px) * 4;

      // Olive-sage #3f5722 transitioning toward dried olive #596e35 at tips
      const baseR = 63 + tipFade * 26;
      const baseG = 87 + tipFade * 23;
      const baseB = 34 + tipFade * 19;

      cImg.data[idx] = clamp(Math.round(baseR + fiber * 22 + fuzz * 10), 0, 255);
      cImg.data[idx + 1] = clamp(Math.round(baseG + fiber * 26 + fuzz * 12), 0, 255);
      cImg.data[idx + 2] = clamp(Math.round(baseB + fiber * 14 + fuzz * 7), 0, 255);
      cImg.data[idx + 3] = 255;

      // Matte fuzzy roughness ~0.76 (0.70..0.85)
      const roughByte = clamp(Math.round((0.76 + fiber * 0.12 + fuzz * 0.05) * 255), 0, 255);
      rImg.data[idx] = roughByte;
      rImg.data[idx + 1] = roughByte;
      rImg.data[idx + 2] = roughByte;
      rImg.data[idx + 3] = 255;

      // Strong fibrous botanical bump
      const bumpByte = clamp(Math.round(128 + fiber * 64 + fuzz * 26), 0, 255);
      bImg.data[idx] = bumpByte;
      bImg.data[idx + 1] = bumpByte;
      bImg.data[idx + 2] = bumpByte;
      bImg.data[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const colorMap = new THREE.CanvasTexture(cCanvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.wrapS = THREE.RepeatWrapping;
  colorMap.wrapT = THREE.ClampToEdgeWrapping;
  colorMap.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.ClampToEdgeWrapping;
  roughnessMap.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;
  bumpMap.needsUpdate = true;

  return { colorMap, roughnessMap, bumpMap };
}

/**
 * Generates fine lathe-turned micro-groove textures for the recessed steel core sleeve.
 */
function createCoreSleeveTextures() {
  const w = 256;
  const h = 256;

  if (typeof document === "undefined") {
    const t = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
    t.needsUpdate = true;
    return { coreRoughnessMap: t, coreBumpMap: t };
  }

  const rCanvas = document.createElement("canvas");
  rCanvas.width = w;
  rCanvas.height = h;
  const rCtx = rCanvas.getContext("2d");

  const bCanvas = document.createElement("canvas");
  bCanvas.width = w;
  bCanvas.height = h;
  const bCtx = bCanvas.getContext("2d");

  const rImg = rCtx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);

  for (let py = 0; py < h; py++) {
    const groove = Math.sin(py * 1.45) * 0.5 + 0.5;
    for (let px = 0; px < w; px++) {
      const idx = (py * w + px) * 4;
      const noise = hash2(px * 0.8, py * 0.8) - 0.5;

      const rByte = clamp(Math.round((0.36 + (groove - 0.5) * 0.08 + noise * 0.03) * 255), 0, 255);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      const bByte = clamp(Math.round(128 + (groove - 0.5) * 28 + noise * 10), 0, 255);
      bImg.data[idx] = bByte;
      bImg.data[idx + 1] = bByte;
      bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;
    }
  }

  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const coreRoughnessMap = new THREE.CanvasTexture(rCanvas);
  coreRoughnessMap.wrapS = THREE.RepeatWrapping;
  coreRoughnessMap.wrapT = THREE.RepeatWrapping;
  coreRoughnessMap.needsUpdate = true;

  const coreBumpMap = new THREE.CanvasTexture(bCanvas);
  coreBumpMap.wrapS = THREE.RepeatWrapping;
  coreBumpMap.wrapT = THREE.RepeatWrapping;
  coreBumpMap.needsUpdate = true;

  return { coreRoughnessMap, coreBumpMap };
}

/**
 * Adds warm juicy subsurface wrap & backlit translucency plus dial overlay blending
 * to MeshPhysicalMaterial via onBeforeCompile.
 */
function configureTomatoSkinMaterial(material, { dialOverlayMap = null, cacheKey }) {
  material.customProgramCacheKey = () => cacheKey;
  material.userData.pomodoroMixValue = 0;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPomodoroMix = { value: material.userData.pomodoroMixValue };
    if (dialOverlayMap) {
      shader.uniforms.uDialMap = { value: dialOverlayMap };
    }
    material.userData.shader = shader;

    let frag = shader.fragmentShader;
    const uniformHeader = dialOverlayMap
      ? "uniform float uPomodoroMix;\nuniform sampler2D uDialMap;\n"
      : "uniform float uPomodoroMix;\n";
    frag = uniformHeader + frag;

    if (dialOverlayMap) {
      frag = frag.replace(
        "#include <map_fragment>",
        `
        #include <map_fragment>
        vec4 dialOverlay = texture2D( uDialMap, vMapUv );
        float dialReveal = smoothstep( 0.12, 0.88, uPomodoroMix );
        float dialMask = dialOverlay.a * dialReveal;
        diffuseColor.rgb = mix( diffuseColor.rgb, dialOverlay.rgb, dialMask );
        `,
      );
      frag = frag.replace(
        "#include <roughnessmap_fragment>",
        `
        #include <roughnessmap_fragment>
        // Smoothly transition skin roughness (~0.30) toward satin Pomodoro lacquer (~0.19),
        // with silkscreen ink slightly more matte (~0.38)
        roughnessFactor = mix( roughnessFactor, 0.19, uPomodoroMix );
        roughnessFactor = mix( roughnessFactor, 0.38, dialMask );
        `,
      );
    } else {
      frag = frag.replace(
        "#include <roughnessmap_fragment>",
        `
        #include <roughnessmap_fragment>
        roughnessFactor = mix( roughnessFactor, 0.19, uPomodoroMix );
        `,
      );
    }

    // Warm juicy tomato subsurface wrap & backlit translucency
    frag = frag.replace(
      "#include <lights_fragment_end>",
      `
      #include <lights_fragment_end>
      float sssWeight = mix( 1.0, 0.32, uPomodoroMix );
      vec3 sssColor = vec3( 0.85, 0.045, 0.008 );
      float sssRim = pow( 1.0 - saturate( dot( geometryNormal, geometryViewDir ) ), 2.2 );

      #if ( NUM_DIR_LIGHTS > 0 )
        for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
          vec3 lDir = directionalLights[ i ].direction;
          vec3 lCol = directionalLights[ i ].color;
          float ndl = dot( geometryNormal, lDir );
          float wrap = max( 0.0, ( ndl + 0.42 ) / 1.42 ) * smoothstep( 0.5, -0.3, ndl );
          float backScatter = pow( saturate( dot( geometryViewDir, -lDir ) * 0.5 + 0.5 ), 2.4 );
          reflectedLight.directDiffuse += sssColor * lCol * ( wrap * 0.14 + backScatter * sssRim * 0.28 ) * sssWeight;
        }
      #endif

      #if ( NUM_POINT_LIGHTS > 0 )
        for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
          vec3 pVec = pointLights[ i ].position - geometryPosition;
          float pDist = length( pVec );
          vec3 pDir = pVec / max( pDist, 0.0001 );
          float pAtten = getDistanceAttenuation( pDist, pointLights[ i ].distance, pointLights[ i ].decay );
          vec3 pCol = pointLights[ i ].color * pAtten;
          float ndl = dot( geometryNormal, pDir );
          float wrap = max( 0.0, ( ndl + 0.42 ) / 1.42 ) * smoothstep( 0.5, -0.3, ndl );
          float backScatter = pow( saturate( dot( geometryViewDir, -pDir ) * 0.5 + 0.5 ), 2.4 );
          reflectedLight.directDiffuse += sssColor * pCol * ( wrap * 0.14 + backScatter * sssRim * 0.28 ) * sssWeight;
        }
      #endif

      #if defined( RE_IndirectDiffuse )
        reflectedLight.indirectDiffuse += sssColor * irradiance * ( 0.03 + 0.11 * sssRim ) * sssWeight;
      #endif
      `,
    );

    shader.fragmentShader = frag;
  };
}

/**
 * Builds an organic, asymmetrically curled 6-sepal botanical calyx + woody curved stem
 * matching real vine-ripened tomato morphology (zero floating parts).
 */
function buildNaturalCalyxAndStemGeometry(evalUpperY) {
  const parts = [];

  // 1. Small irregular organic calyx hub nestled in the stem basin (r = 0..0.048)
  const collarRadialSegs = 64;
  const collarRings = [];
  const collarRingCount = 12;
  for (let i = 0; i < collarRingCount; i++) {
    const t = i / (collarRingCount - 1);
    let rBase;
    let yBase;
    if (i === 0) {
      rBase = 0;
      yBase = 0.546;
    } else if (t < 0.36) {
      const st = t / 0.36;
      rBase = st * 0.046;
      yBase = 0.546 + st * 0.015;
    } else {
      const st = (t - 0.36) / 0.64;
      rBase = 0.046 * (1 - st) + 0.024 * st;
      yBase = 0.561 + Math.sin(st * Math.PI * 0.5) * 0.026;
    }
    collarRings.push({
      r: rBase,
      y: yBase,
      v: t * 0.32,
      deform: (r, y, theta) => {
        if (r === 0) return { r: 0, y };
        const asym =
          0.22 * Math.cos(6 * theta + 0.4) +
          0.14 * Math.cos(3 * theta - 0.9) +
          0.10 * Math.sin(5 * theta + 1.2);
        const rDeformed = r * (1 + asym * smoothstep(0.012, 0.046, r));
        const surfY = evalUpperY(rDeformed, theta);
        const yDeformed = t <= 0.36 ? surfY - 0.0025 : Math.max(y, surfY + 0.004);
        return { r: rDeformed, y: yDeformed };
      },
    });
  }
  parts.push(buildTomatoLatheGrid(collarRings, collarRadialSegs, { hasBottomPole: true, hasTopPole: false }));

  // 2. Six narrow, organically asymmetric curling botanical sepals (varied angles, lengths, arcs)
  const sepalConfigs = [
    { angle: 0.14, len: 0.255, width: 0.0175, sAmp: 0.065, liftMax: 0.042, curlDown: 0.010 },
    { angle: 1.12, len: 0.230, width: 0.0155, sAmp: -0.055, liftMax: 0.030, curlDown: 0.005 },
    { angle: 2.24, len: 0.270, width: 0.0185, sAmp: 0.072, liftMax: 0.052, curlDown: 0.016 },
    { angle: 3.18, len: 0.205, width: 0.0150, sAmp: -0.048, liftMax: 0.022, curlDown: 0.004 },
    { angle: 4.30, len: 0.260, width: 0.0170, sAmp: 0.060, liftMax: 0.046, curlDown: 0.012 },
    { angle: 5.34, len: 0.220, width: 0.0160, sAmp: -0.062, liftMax: 0.034, curlDown: 0.008 },
  ];

  const sepalLengthSteps = 34;
  const sepalCrossSegs = 14;

  for (let k = 0; k < sepalConfigs.length; k++) {
    const cfg = sepalConfigs[k];
    const posArr = [];
    const uvArr = [];
    const idxArr = [];

    for (let i = 0; i <= sepalLengthSteps; i++) {
      const t = i / sepalLengthSteps;
      const rCenter = 0.018 + t * (cfg.len - 0.018);
      // Organic S-curve sweep in angle as sepal grows outward
      const thetaCenter = cfg.angle + cfg.sAmp * Math.sin(t * Math.PI * 1.35) * smoothstep(0.12, 0.9, t);

      // Narrow botanical leaf profile tapering to a fine curling tip
      const halfWidth =
        cfg.width * Math.pow(1 - t, 0.68) * (0.85 + 0.28 * Math.sin(t * Math.PI * 0.7)) +
        0.0007 * (1 - t);
      const thickTop = 0.0092 * Math.pow(1 - t, 0.75) + 0.0014;

      // Hugs dimple surface near root (t < 0.26), then arches & curls gracefully off shoulder
      const archLift =
        cfg.liftMax * Math.pow(smoothstep(0.22, 0.92, t), 1.45) -
        cfg.curlDown * Math.pow(smoothstep(0.74, 1.0, t), 2.0);

      const dr = 0.004;
      const y1 = evalUpperY(Math.max(0.002, rCenter - dr), thetaCenter);
      const y2 = evalUpperY(rCenter + dr, thetaCenter);
      const tangent = new THREE.Vector3(
        Math.sin(thetaCenter) * (2 * dr),
        y2 - y1,
        Math.cos(thetaCenter) * (2 * dr),
      ).normalize();
      const lateral = new THREE.Vector3(Math.cos(thetaCenter), 0, -Math.sin(thetaCenter)).normalize();
      const upNormal = new THREE.Vector3().crossVectors(tangent, lateral).normalize();

      for (let j = 0; j <= sepalCrossSegs; j++) {
        const s = j / sepalCrossSegs;
        const angle = s * Math.PI * 2;
        const latNorm = Math.cos(angle);
        const vertNorm = Math.sin(angle);

        const latOffset = latNorm * halfWidth;
        const xSample = rCenter * Math.sin(thetaCenter) + lateral.x * latOffset;
        const zSample = rCenter * Math.cos(thetaCenter) + lateral.z * latOffset;
        const rSample = Math.hypot(xSample, zSample);
        const thetaSample = Math.atan2(xSample, zSample);
        const surfY = evalUpperY(rSample, thetaSample);

        // Subtle longitudinal midrib + slight V-fold trough like real tomato sepals
        const midrib = vertNorm > 0 ? 0.0022 * (1 - latNorm * latNorm) * (1 - t * 0.5) : 0;
        const cup = 0.0025 * (latNorm * latNorm) * smoothstep(0.15, 0.7, t);
        const embed = 0.0024 * (1 - smoothstep(0.2, 0.45, t)) + 0.0014 * smoothstep(0.2, 0.45, t);
        const normalOffset =
          (vertNorm >= 0 ? vertNorm * thickTop + midrib : vertNorm * embed) + archLift + cup;

        posArr.push(
          xSample + upNormal.x * normalOffset,
          surfY + upNormal.y * normalOffset,
          zSample + upNormal.z * normalOffset,
        );
        uvArr.push(s, t);
      }
    }

    const rowStride = sepalCrossSegs + 1;
    for (let i = 0; i < sepalLengthSteps; i++) {
      for (let j = 0; j < sepalCrossSegs; j++) {
        const a = i * rowStride + j;
        const b = i * rowStride + (j + 1);
        const c = (i + 1) * rowStride + (j + 1);
        const d = (i + 1) * rowStride + j;
        idxArr.push(a, b, c);
        idxArr.push(a, c, d);
      }
    }

    // Cap tip cleanly at t = 1
    const tipCenterIdx = posArr.length / 3;
    const tipR = cfg.len;
    const tipTheta = cfg.angle + cfg.sAmp * Math.sin(Math.PI * 1.35) * smoothstep(0.12, 0.9, 1);
    const tipSurfY = evalUpperY(tipR, tipTheta);
    const tipLift = cfg.liftMax - cfg.curlDown;
    posArr.push(tipR * Math.sin(tipTheta), tipSurfY + tipLift, tipR * Math.cos(tipTheta));
    uvArr.push(0.5, 1.0);
    const lastRow = sepalLengthSteps * rowStride;
    for (let j = 0; j < sepalCrossSegs; j++) {
      idxArr.push(lastRow + j, lastRow + j + 1, tipCenterIdx);
    }

    const sepalGeo = new THREE.BufferGeometry();
    sepalGeo.setAttribute("position", new THREE.Float32BufferAttribute(posArr, 3));
    sepalGeo.setAttribute("uv", new THREE.Float32BufferAttribute(uvArr, 2));
    sepalGeo.setIndex(idxArr);
    smoothPeriodicGridNormals(sepalGeo, sepalCrossSegs, sepalLengthSteps + 1, false, false);
    parts.push(sepalGeo);
  }

  // 3. Organically bent/curved woody-fibrous central stem (y = 0.548 up to y ≈ 0.775)
  const stemHeightSteps = 28;
  const stemRadialSegs = 36;
  const stemPos = [];
  const stemUv = [];
  const stemIdx = [];
  const stemStride = stemRadialSegs + 1;

  function stemCenter(t) {
    // Organic natural vine bend + slight knuckle curve
    const x = 0.028 * Math.pow(t, 1.55) + 0.008 * Math.sin(t * Math.PI * 1.4);
    const z = -0.018 * Math.pow(t, 1.35) + 0.005 * Math.sin(t * Math.PI);
    const y = 0.548 + t * (0.775 - 0.548) - 0.004 * t * t;
    return { x, y, z };
  }

  for (let i = 0; i <= stemHeightSteps; i++) {
    const t = i / stemHeightSteps;
    const c = stemCenter(t);
    const rootFlare = 0.018 * Math.exp(-t * 9.0);
    const knuckle = 0.0035 * Math.exp(-Math.pow((t - 0.18) / 0.08, 2));
    const shaftR = 0.0235 * (1 - 0.20 * t) + rootFlare + knuckle;
    const isTopBevel = i === stemHeightSteps;

    for (let j = 0; j <= stemRadialSegs; j++) {
      const u = j / stemRadialSegs;
      const angle = u * Math.PI * 2;
      // Irregular longitudinal fibrous ribs
      const rib =
        1 +
        0.075 * Math.cos(6 * angle + 0.3) +
        0.035 * Math.sin(4 * angle - 0.8) +
        0.025 * Math.cos(9 * angle + 1.1);
      const r = (isTopBevel ? shaftR * 0.72 : shaftR) * rib;
      // Natural angled snip at cut end
      const snipTilt = t > 0.86 ? ((Math.sin(angle + 0.4) * 0.0035 - 0.001) * (t - 0.86)) / 0.14 : 0;

      stemPos.push(c.x + r * Math.sin(angle), c.y + snipTilt + (isTopBevel ? 0.001 : 0), c.z + r * Math.cos(angle));
      stemUv.push(u, t);
    }
  }

  const topC = stemCenter(1.0);
  const topCenterIndex = stemPos.length / 3;
  stemPos.push(topC.x, topC.y - 0.0012, topC.z);
  stemUv.push(0.5, 1.0);

  for (let i = 0; i < stemHeightSteps; i++) {
    for (let j = 0; j < stemRadialSegs; j++) {
      const a = i * stemStride + j;
      const b = i * stemStride + (j + 1);
      const c = (i + 1) * stemStride + (j + 1);
      const d = (i + 1) * stemStride + j;
      stemIdx.push(a, b, c);
      stemIdx.push(a, c, d);
    }
  }

  const topRingStart = stemHeightSteps * stemStride;
  for (let j = 0; j < stemRadialSegs; j++) {
    stemIdx.push(topRingStart + j, topRingStart + j + 1, topCenterIndex);
  }

  const stemGeo = new THREE.BufferGeometry();
  stemGeo.setAttribute("position", new THREE.Float32BufferAttribute(stemPos, 3));
  stemGeo.setAttribute("uv", new THREE.Float32BufferAttribute(stemUv, 2));
  stemGeo.setIndex(stemIdx);
  smoothPeriodicGridNormals(stemGeo, stemRadialSegs, stemHeightSteps + 1, false, false);
  parts.push(stemGeo);

  const merged = BufferGeometryUtils.mergeGeometries(parts, false);
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Builds the flush-mounted inlaid ivory triangular pointer on lowerShell at +Z (y ≈ 0.252).
 */
function buildPointerTriangleGeometry(evalLowerR) {
  const yCenter = 0.252;
  const yBot = 0.236;
  const yTop = 0.268;
  const halfBase = 0.0165;

  const pts2D = [
    { dy: yBot - yCenter, dx: -halfBase },
    { dy: yBot - yCenter, dx: halfBase },
    { dy: yTop - yCenter, dx: 0 },
  ];

  function projectToShell(dx, dy, rOffset) {
    const y = yCenter + dy;
    const rBase = evalLowerR(y);
    const theta = dx / rBase;
    const r = rBase + rOffset;
    return [r * Math.sin(theta), y, r * Math.cos(theta)];
  }

  const frontPts = pts2D.map((p) => projectToShell(p.dx * 0.86, p.dy * 0.86, 0.0016));
  const midPts = pts2D.map((p) => projectToShell(p.dx, p.dy, 0.0003));
  const backPts = pts2D.map((p) => projectToShell(p.dx * 1.03, p.dy * 1.03, -0.0035));

  const positions = [];
  const uvs = [];
  const indices = [];

  function pushTri(a, b, c) {
    const base = positions.length / 3;
    positions.push(...a, ...b, ...c);
    uvs.push(0, 0, 1, 0, 0.5, 1);
    indices.push(base, base + 1, base + 2);
  }

  pushTri(frontPts[0], frontPts[1], frontPts[2]);

  for (let i = 0; i < 3; i++) {
    const n = (i + 1) % 3;
    pushTri(midPts[i], midPts[n], frontPts[n]);
    pushTri(midPts[i], frontPts[n], frontPts[i]);

    pushTri(backPts[i], backPts[n], midPts[n]);
    pushTri(backPts[i], midPts[n], midPts[i]);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Creates a hyper-realistic natural fresh heirloom tomato that smoothly converts
 * into a working mechanical Pomodoro timer on demand.
 * Scale: 1 unit = 10 cm. Resting base at y = 0, centered on X/Z around (0, 0).
 * @returns {THREE.Group}
 */
export function createPomodoroTimer() {
  const group = new THREE.Group();
  group.name = "pomodoroTimer";

  // ---------------------------------------------------------------------------
  // 1. Master Continuous Organic Tomato Silhouette Spline (r, y)
  //    Resting flat/stably at y = 0 with a subtle natural blossom-end dimple
  // ---------------------------------------------------------------------------
  const profileCurve = new THREE.SplineCurve([
    new THREE.Vector2(0.000, 0.0045), // Blossom-end dimple center
    new THREE.Vector2(0.036, 0.0028), // Blossom dimple slope
    new THREE.Vector2(0.088, 0.0000), // Subtle stable resting contact ring at y = 0
    new THREE.Vector2(0.155, 0.0000), // Flat resting underside (r ≈ 0.16)
    new THREE.Vector2(0.228, 0.0075), // Smooth curved bottom cheek
    new THREE.Vector2(0.335, 0.0520), // Swelling lower belly
    new THREE.Vector2(0.415, 0.1450), // Lower mid body
    new THREE.Vector2(0.443, 0.2400), // Smooth convex approach to equator
    new THREE.Vector2(0.452, 0.2950), // Exact circular split plane (r = 0.452)
    new THREE.Vector2(0.455, 0.3520), // Widest plump equator (maxR ≈ 0.455)
    new THREE.Vector2(0.440, 0.4550), // Upper body curve
    new THREE.Vector2(0.378, 0.5780), // Rising into shoulder
    new THREE.Vector2(0.242, 0.6600), // Top shoulder crest (~0.66 height)
    new THREE.Vector2(0.158, 0.6240), // Entering stem basin
    new THREE.Vector2(0.082, 0.5740), // Stem basin slope
    new THREE.Vector2(0.000, 0.5480), // Stem dimple floor
  ]);

  const sampleCount = 1400;
  const spacedPts = profileCurve.getSpacedPoints(sampleCount);
  const arcLengths = new Float32Array(sampleCount + 1);
  for (let i = 1; i <= sampleCount; i++) {
    const dx = spacedPts[i].x - spacedPts[i - 1].x;
    const dy = spacedPts[i].y - spacedPts[i - 1].y;
    arcLengths[i] = arcLengths[i - 1] + Math.hypot(dx, dy);
  }
  const totalSplineLen = arcLengths[sampleCount];

  function findIndexForY(targetY, startIdx, endIdx) {
    for (let i = startIdx; i < endIdx; i++) {
      if ((spacedPts[i].y <= targetY && spacedPts[i + 1].y >= targetY) ||
          (spacedPts[i].y >= targetY && spacedPts[i + 1].y <= targetY)) {
        const t = (targetY - spacedPts[i].y) / (spacedPts[i + 1].y - spacedPts[i].y || 1e-6);
        return i + clamp(t, 0, 1);
      }
    }
    return startIdx;
  }

  function sampleAtFloatIndex(fIdx) {
    const i0 = Math.floor(clamp(fIdx, 0, sampleCount - 1));
    const i1 = Math.min(sampleCount, i0 + 1);
    const frac = fIdx - i0;
    return {
      r: spacedPts[i0].x * (1 - frac) + spacedPts[i1].x * frac,
      y: spacedPts[i0].y * (1 - frac) + spacedPts[i1].y * frac,
      s: arcLengths[i0] * (1 - frac) + arcLengths[i1] * frac,
    };
  }

  // Both halves meet at the exact seam index y = 0.2950
  const fIdxSeam = findIndexForY(0.2950, Math.floor(sampleCount * 0.25), Math.floor(sampleCount * 0.65));
  const seamSample = sampleAtFloatIndex(fIdxSeam);
  const seamPrev = sampleAtFloatIndex(Math.max(0, fIdxSeam - 2));
  const seamNext = sampleAtFloatIndex(Math.min(sampleCount, fIdxSeam + 2));

  // Analytical tangent & outward unit normal at y = 0.2950 shared identically by lowerShell & upperDome
  const drSeam = seamNext.r - seamPrev.r;
  const dySeam = seamNext.y - seamPrev.y;
  const tLenSeam = Math.hypot(drSeam, dySeam) || 1;
  const seamNr = dySeam / tLenSeam;
  const seamNy = -drSeam / tLenSeam;

  const lowerOuterLen = seamSample.s;
  const upperOuterLen = totalSplineLen - seamSample.s;

  // Organic asymmetrical heirloom lobes (multi-harmonic periodic Fourier waves, zero at y = 0.295)
  function organicUpperField(theta) {
    const c5 = Math.cos(5 * theta + 0.25);
    const c6 = Math.cos(6 * theta - 1.05);
    const c3 = Math.cos(3 * theta + 0.85);
    const c2 = Math.cos(2 * theta - 0.55);
    const c1 = Math.cos(theta + 1.45);
    // Asymmetric lobe depth (0..1 irregular)
    const raw = 0.5 + 0.30 * c5 + 0.14 * c6 + 0.11 * c3 + 0.08 * c2 + 0.06 * c1;
    const crease = Math.pow(clamp(raw, 0, 1), 1.55);
    const tilt = 0.011 * Math.cos(theta - 0.65) + 0.005 * Math.sin(2 * theta + 0.4);
    return { crease, tilt };
  }

  function deformUpper(rBase, yBase, theta) {
    const { crease, tilt } = organicUpperField(theta);
    const wY = smoothstep(0.34, 0.57, yBase);
    const wR = wY * smoothstep(0.20, 0.35, rBase);
    const wDimple = smoothstep(0.45, 0.61, yBase) * smoothstep(0.0, 0.11, rBase);
    const wTilt = smoothstep(0.38, 0.62, yBase) * smoothstep(0.02, 0.18, rBase);
    return {
      r: rBase - 0.021 * wR * crease + 0.006 * wR * Math.sin(2 * theta + 0.9),
      y: yBase - 0.024 * wDimple * crease + tilt * wTilt,
    };
  }

  function deformLower(rBase, yBase, theta) {
    const { crease } = organicUpperField(theta);
    // Subtle lower lobe echo on curved belly (y = 0.05..0.24), zero at flat base & seam
    const wLower = smoothstep(0.045, 0.115, yBase) * (1 - smoothstep(0.175, 0.245, yBase));
    return {
      r: rBase - 0.009 * wLower * crease + 0.003 * wLower * Math.cos(2 * theta - 0.4),
      y: yBase,
    };
  }

  function evalUpperY(rQuery, theta) {
    const iEq = Math.round(findIndexForY(0.352, Math.floor(fIdxSeam), sampleCount));
    for (let i = iEq; i < sampleCount; i++) {
      const r0 = spacedPts[i].x;
      const r1 = spacedPts[i + 1].x;
      if (r0 >= rQuery && r1 <= rQuery) {
        const frac = (r0 - rQuery) / (r0 - r1 || 1e-6);
        const y0 = spacedPts[i].y * (1 - frac) + spacedPts[i + 1].y * frac;
        return deformUpper(rQuery, y0, theta).y;
      }
    }
    return 0.548;
  }

  function evalLowerR(yQuery) {
    const fIdx = findIndexForY(yQuery, 0, Math.ceil(fIdxSeam));
    return sampleAtFloatIndex(fIdx).r;
  }

  // UV v-band mapping on both shells (reserves small margin for internal lips)
  const vLowerMin = 0.02;
  const vLowerMax = 0.96;
  const vUpperMin = 0.03;
  const vUpperMax = 1.00;

  function yToUpperV(targetY) {
    const fIdx = findIndexForY(targetY, Math.floor(fIdxSeam), Math.floor(sampleCount * 0.72));
    const s = sampleAtFloatIndex(fIdx).s;
    const sNorm = (s - seamSample.s) / upperOuterLen;
    return vUpperMin + sNorm * (vUpperMax - vUpperMin);
  }

  function upperVToY(v) {
    if (v < vUpperMin) {
      return 0.295 - (vUpperMin - v) * upperOuterLen;
    }
    const sNorm = clamp((v - vUpperMin) / (vUpperMax - vUpperMin), 0, 1);
    const sTarget = seamSample.s + sNorm * upperOuterLen;
    for (let i = Math.floor(fIdxSeam); i < sampleCount; i++) {
      if (arcLengths[i + 1] >= sTarget) {
        const frac = (sTarget - arcLengths[i]) / (arcLengths[i + 1] - arcLengths[i] || 1e-6);
        return spacedPts[i].y * (1 - frac) + spacedPts[i + 1].y * frac;
      }
    }
    return 0.295;
  }

  function lowerVToY(v) {
    if (v > vLowerMax) {
      return 0.295 + (v - vLowerMax) * lowerOuterLen;
    }
    const sNorm = clamp((v - vLowerMin) / (vLowerMax - vLowerMin), 0, 1);
    const sTarget = sNorm * lowerOuterLen;
    for (let i = 0; i < Math.ceil(fIdxSeam); i++) {
      if (arcLengths[i + 1] >= sTarget) {
        const frac = (sTarget - arcLengths[i]) / (arcLengths[i + 1] - arcLengths[i] || 1e-6);
        return spacedPts[i].y * (1 - frac) + spacedPts[i + 1].y * frac;
      }
    }
    return 0.295;
  }

  const vTickBase = yToUpperV(0.310);
  const vTickMinorTop = yToUpperV(0.321);
  const vTickMajorTop = yToUpperV(0.333);
  const vNumCenter = yToUpperV(0.358);

  const rDial = 0.454;
  const pxPerUnitU = 2048 / (2 * Math.PI * rDial);
  const pxPerUnitV = (1024 * (vUpperMax - vUpperMin)) / upperOuterLen;

  // ---------------------------------------------------------------------------
  // 2. Materials & Procedural Textures
  // ---------------------------------------------------------------------------
  const skinTex = createTomatoSkinAndDialTextures(
    {
      vTickBase,
      vTickMinorTop,
      vTickMajorTop,
      vNumCenter,
      pxPerUnitU,
      pxPerUnitV,
    },
    upperVToY,
    lowerVToY,
  );

  const upperMaterial = new THREE.MeshPhysicalMaterial({
    map: skinTex.upperColorMap,
    roughnessMap: skinTex.upperRoughnessMap,
    bumpMap: skinTex.upperBumpMap,
    bumpScale: 0.0028,
    roughness: 1.0, // modulated by roughnessMap (~0.26..0.35 in tomato mode, blended to ~0.19 in shader)
    metalness: 0.0,
    clearcoat: 0.24,
    clearcoatRoughness: 0.32,
    reflectivity: 0.65,
  });
  configureTomatoSkinMaterial(upperMaterial, {
    dialOverlayMap: skinTex.dialOverlayMap,
    cacheKey: "tomato-upper-v1",
  });

  const lowerMaterial = new THREE.MeshPhysicalMaterial({
    map: skinTex.lowerColorMap,
    roughnessMap: skinTex.lowerRoughnessMap,
    bumpMap: skinTex.lowerBumpMap,
    bumpScale: 0.0028,
    roughness: 1.0,
    metalness: 0.0,
    clearcoat: 0.24,
    clearcoatRoughness: 0.32,
    reflectivity: 0.65,
  });
  configureTomatoSkinMaterial(lowerMaterial, {
    dialOverlayMap: null,
    cacheKey: "tomato-lower-v1",
  });

  const calyxTex = createBotanicalCalyxTextures();
  const calyxMaterial = new THREE.MeshPhysicalMaterial({
    map: calyxTex.colorMap,
    roughnessMap: calyxTex.roughnessMap,
    bumpMap: calyxTex.bumpMap,
    bumpScale: 0.0032,
    roughness: 1.0, // multiplied by roughnessMap (~0.76)
    metalness: 0.0,
    clearcoat: 0.0,
    sheen: 0.55,
    sheenColor: new THREE.Color(0x94ad6e),
    sheenRoughness: 0.75,
  });

  const coreTex = createCoreSleeveTextures();
  const coreSteelMaterial = new THREE.MeshStandardMaterial({
    color: 0x26292f,
    metalness: 0.78,
    roughness: 1.0,
    roughnessMap: coreTex.coreRoughnessMap,
    bumpMap: coreTex.coreBumpMap,
    bumpScale: 0.0012,
  });

  const pointerMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xf6f0e4,
    roughness: 0.30,
    metalness: 0.02,
    clearcoat: 0.50,
    clearcoatRoughness: 0.18,
  });

  // ---------------------------------------------------------------------------
  // 3. Lower Shell Geometry (seamless resting base at y = 0, exact seam at y = 0.295)
  // ---------------------------------------------------------------------------
  // 180 segments = 3 segments per minute, so dial vertices align at every integer minute
  const radialSegments = 180;
  const lowerOuterRings = 52;
  const lowerRings = [];

  for (let i = 0; i <= lowerOuterRings; i++) {
    const t = i / lowerOuterRings;
    const fIdx = t * fIdxSeam;
    const pt = sampleAtFloatIndex(fIdx);
    const v = vLowerMin + (pt.s / lowerOuterLen) * (vLowerMax - vLowerMin);
    const isPole = i === 0;
    const isSeam = i === lowerOuterRings;
    lowerRings.push({
      r: isPole ? 0.0 : isSeam ? 0.4520 : pt.r,
      y: isPole ? 0.0045 : isSeam ? 0.2950 : Math.max(0, pt.y),
      v: isPole ? 0.0 : isSeam ? vLowerMax : v,
      deform: isPole || isSeam ? null : deformLower,
    });
  }

  // Separate tucked inward lip rings so outer boundary at (r=0.4520, y=0.2950) has zero coplanar shadow seam
  const lowerSeamRingIndex = lowerOuterRings;
  lowerRings.push(
    { r: 0.4508, y: 0.2940, v: vLowerMax + 0.005 },
    { r: 0.4368, y: 0.2940, v: 0.985 },
    { r: 0.4368, y: 0.2680, v: 0.995 },
    { r: 0.0000, y: 0.2680, v: 1.000 },
  );

  const lowerShellGeo = buildTomatoLatheGrid(lowerRings, radialSegments, {
    hasBottomPole: true,
    hasTopPole: true,
  });
  setRingAnalyticalNormal(lowerShellGeo, lowerSeamRingIndex, radialSegments, seamNy, seamNr);

  const lowerShell = new THREE.Mesh(lowerShellGeo, lowerMaterial);
  lowerShell.name = "lowerShell";
  lowerShell.castShadow = true;
  lowerShell.receiveShadow = true;
  group.add(lowerShell);

  // Flush-mounted inlaid ivory triangular pointer on lowerShell facing +Z (hidden at pomodoroMix === 0)
  const pointerGeo = buildPointerTriangleGeometry(evalLowerR);
  const pointerMesh = new THREE.Mesh(pointerGeo, pointerMaterial);
  pointerMesh.name = "indexPointer";
  pointerMesh.castShadow = true;
  pointerMesh.receiveShadow = true;
  lowerShell.add(pointerMesh);

  // ---------------------------------------------------------------------------
  // 4. Recessed Dark Steel Mechanical Core Sleeve (hidden at pomodoroMix === 0)
  // ---------------------------------------------------------------------------
  const coreProfile = [
    new THREE.Vector2(0.415, 0.262),
    new THREE.Vector2(0.436, 0.262),
    new THREE.Vector2(0.436, 0.335),
    new THREE.Vector2(0.415, 0.335),
    new THREE.Vector2(0.415, 0.262),
  ];
  const coreGeo = new THREE.LatheGeometry(coreProfile, 128);
  coreGeo.computeVertexNormals();
  const coreSleeve = new THREE.Mesh(coreGeo, coreSteelMaterial);
  coreSleeve.name = "mechanicalCoreSleeve";
  coreSleeve.castShadow = true;
  coreSleeve.receiveShadow = true;
  group.add(coreSleeve);

  // ---------------------------------------------------------------------------
  // 5. Upper Dome Geometry (exact flush circular boundary at y = 0.295)
  // ---------------------------------------------------------------------------
  const upperOuterRings = 58;
  const upperRings = [
    { r: 0.0000, y: 0.3180, v: 0.002 },
    { r: 0.4368, y: 0.3180, v: 0.008 },
    { r: 0.4368, y: 0.2960, v: 0.015 },
    { r: 0.4508, y: 0.2960, v: vUpperMin - 0.005 },
  ];
  const upperSeamRingIndex = upperRings.length;

  for (let i = 0; i <= upperOuterRings; i++) {
    const t = i / upperOuterRings;
    const fIdx = fIdxSeam + t * (sampleCount - fIdxSeam);
    const pt = sampleAtFloatIndex(fIdx);
    const v = vUpperMin + ((pt.s - seamSample.s) / upperOuterLen) * (vUpperMax - vUpperMin);
    const isSeam = i === 0;
    const isPole = i === upperOuterRings;
    upperRings.push({
      r: isSeam ? 0.4520 : isPole ? 0.0 : pt.r,
      y: isSeam ? 0.2950 : isPole ? 0.5480 : pt.y,
      v: isSeam ? vUpperMin : isPole ? 1.0 : v,
      deform: isSeam || isPole ? null : deformUpper,
    });
  }

  const upperDomeGeo = buildTomatoLatheGrid(upperRings, radialSegments, {
    hasBottomPole: true,
    hasTopPole: true,
  });
  setRingAnalyticalNormal(upperDomeGeo, upperSeamRingIndex, radialSegments, seamNy, seamNr);

  const upperDome = new THREE.Mesh(upperDomeGeo, upperMaterial);
  upperDome.name = "upperDome";
  upperDome.castShadow = true;
  upperDome.receiveShadow = true;
  group.add(upperDome);

  // ---------------------------------------------------------------------------
  // 6. Natural Fuzzy Botanical Calyx & Curved Stem (attached to upperDome)
  // ---------------------------------------------------------------------------
  const calyxGeo = buildNaturalCalyxAndStemGeometry(evalUpperY);
  const calyxStem = new THREE.Mesh(calyxGeo, calyxMaterial);
  calyxStem.name = "calyxStem";
  calyxStem.castShadow = true;
  calyxStem.receiveShadow = true;
  upperDome.add(calyxStem);

  // Tag every mesh for clean raycasting
  group.traverse((obj) => {
    if (obj.isMesh) {
      obj.userData.isPomodoroPart = true;
    }
  });

  // ---------------------------------------------------------------------------
  // 7. Mode & Timer State API
  // ---------------------------------------------------------------------------
  let currentMinutes = 25;
  let currentPomodoroMix = 0;

  const setMinutes = (mins) => {
    currentMinutes = mins;
    upperDome.rotation.y = -(mins / 60) * Math.PI * 2;
  };

  const getMinutes = () => currentMinutes;

  const setPomodoroMix = (t) => {
    const mix = clamp(t, 0, 1);
    currentPomodoroMix = mix;

    // Smooth mechanical parting lift (-0.0003 overlap at natural tomato, +0.006m gap at Pomodoro)
    upperDome.position.y = -0.0003 + 0.0063 * mix;

    // Reveal dark steel core sleeve only once the seam begins opening
    coreSleeve.visible = mix > 0.02;
    const coreScaleXZ = 0.965 + 0.035 * mix;
    coreSleeve.scale.set(coreScaleXZ, 1, coreScaleXZ);

    // Flush ivory pointer slides smoothly out from inside the lower shell
    pointerMesh.visible = mix > 0.01;
    pointerMesh.position.z = -0.0045 * (1 - mix);

    // Update shader uniforms & waxy-skin-to-satin-lacquer physical parameters
    for (const mat of [upperMaterial, lowerMaterial]) {
      mat.userData.pomodoroMixValue = mix;
      if (mat.userData.shader) {
        mat.userData.shader.uniforms.uPomodoroMix.value = mix;
      }
      mat.clearcoat = 0.24 + (0.72 - 0.24) * mix;
      mat.clearcoatRoughness = 0.32 + (0.16 - 0.32) * mix;
    }
    upperMaterial.bumpScale = 0.0028 + (0.0014 - 0.0028) * mix;
    lowerMaterial.bumpScale = 0.0028 + (0.0012 - 0.0028) * mix;
  };

  const convertToPomodoro = () => {
    setPomodoroMix(1);
  };

  const resetToTomato = () => {
    setPomodoroMix(0);
  };

  const getState = () => ({
    mode: currentPomodoroMix >= 0.5 ? "pomodoro" : "tomato",
    pomodoroMix: currentPomodoroMix,
    minutes: currentMinutes,
  });

  // Default state: natural fresh tomato ("tomato", pomodoroMix = 0), pre-indexed at 25 min
  setMinutes(25);
  setPomodoroMix(0);

  group.userData.upperDome = upperDome;
  group.userData.lowerShell = lowerShell;
  group.userData.calyxStem = calyxStem;
  group.userData.indexPointer = pointerMesh;
  group.userData.mechanicalCoreSleeve = coreSleeve;
  group.userData.setMinutes = setMinutes;
  group.userData.getMinutes = getMinutes;
  group.userData.setPomodoroMix = setPomodoroMix;
  group.userData.convertToPomodoro = convertToPomodoro;
  group.userData.resetToTomato = resetToTomato;
  group.userData.getState = getState;

  return group;
}

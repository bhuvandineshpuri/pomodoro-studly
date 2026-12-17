import * as THREE from "three";

/**
 * Deterministic 2D hash returning [0, 1) for procedural surface micro-grain.
 */
function hash2D(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

/**
 * Smoothly interpolated periodic value noise on [0, 1) x [0, 1).
 */
function periodicNoise(u, v, freqU, freqV) {
  const x = u * freqU;
  const y = v * freqV;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const x0 = ((ix % freqU) + freqU) % freqU;
  const x1 = (x0 + 1) % freqU;
  const y0 = ((iy % freqV) + freqV) % freqV;
  const y1 = (y0 + 1) % freqV;

  const n00 = hash2D(x0, y0);
  const n10 = hash2D(x1, y0);
  const n01 = hash2D(x0, y1);
  const n11 = hash2D(x1, y1);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

/**
 * Configures a procedural DataTexture with proper mipmapping and color space.
 */
function makeDataTexture(data, width, height, { colorSpace = THREE.NoColorSpace, repeatX = 1, repeatY = 1 } = {}) {
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  tex.colorSpace = colorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates circumferential lathe-turned brushed brass color, roughness, and bump maps.
 * U = circumferential around barrel, V = axial along barrel.
 */
function createBrushedBrassTextures() {
  const w = 512;
  const h = 512;
  const colorData = new Uint8Array(w * h * 4);
  const roughData = new Uint8Array(w * h * 4);
  const bumpData = new Uint8Array(w * h * 4);

  // Precompute axial (V) lathe ring tracks for crisp circumferential turning marks
  const axialTrack = new Float32Array(h);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    const fine =
      Math.sin(v * Math.PI * 2 * 140) * 0.25 +
      Math.sin(v * Math.PI * 2 * 230 + 1.3) * 0.2 +
      (hash2D(17.3, y) - 0.5) * 0.55;
    const medium =
      Math.sin(v * Math.PI * 2 * 36 + 0.7) * 0.3 +
      (hash2D(5.1, Math.floor(y / 2)) - 0.5) * 0.4;
    axialTrack[y] = fine * 0.65 + medium * 0.35;
  }

  for (let y = 0; y < h; y++) {
    const v = y / h;
    const ring = axialTrack[y];
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const idx = (y * w + x) * 4;

      // Subtle circumferential variation along U so lathe grooves feel organic
      const macroVar = periodicNoise(u, v, 4, 8);
      const streakMod = periodicNoise(u, v, 6, 96);
      const microGrain = (hash2D(x * 1.7, y * 1.3) - 0.5) * 0.12;

      const groove = ring * (0.65 + 0.35 * streakMod) + (macroVar - 0.5) * 0.22 + microGrain;

      // Subtle warm alloy micro-tint (multiplied with material color 0xd4ad5a)
      const tone = Math.max(0.91, Math.min(1.0, 0.965 + groove * 0.045));
      colorData[idx] = Math.round(255 * tone);
      colorData[idx + 1] = Math.round(251 * tone);
      colorData[idx + 2] = Math.round(240 * tone);
      colorData[idx + 3] = 255;

      // Roughness map (green channel read by PBR; modulated around 0.74..0.98)
      const rVal = Math.max(178, Math.min(252, Math.round(216 - groove * 34 + (macroVar - 0.5) * 20)));
      roughData[idx] = rVal;
      roughData[idx + 1] = rVal;
      roughData[idx + 2] = rVal;
      roughData[idx + 3] = 255;

      // Bump map (centered at 128)
      const bVal = Math.max(60, Math.min(200, Math.round(128 + groove * 48)));
      bumpData[idx] = bVal;
      bumpData[idx + 1] = bVal;
      bumpData[idx + 2] = bVal;
      bumpData[idx + 3] = 255;
    }
  }

  return {
    map: makeDataTexture(colorData, w, h, { colorSpace: THREE.SRGBColorSpace }),
    roughnessMap: makeDataTexture(roughData, w, h),
    bumpMap: makeDataTexture(bumpData, w, h),
  };
}

/**
 * Generates seamless periodic diamond-knurled brass textures for the grip section.
 */
function createKnurlTextures() {
  const w = 256;
  const h = 256;
  const colorData = new Uint8Array(w * h * 4);
  const roughData = new Uint8Array(w * h * 4);
  const bumpData = new Uint8Array(w * h * 4);

  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const idx = (y * w + x) * 4;

      // Two opposing 45-degree helical V-grooves (2x2 cells per tile, periodic)
      const p1 = (2 * u + 2 * v) % 1;
      const p2 = ((2 * u - 2 * v) % 1 + 1) % 1;
      const d1 = Math.abs(p1 - 0.5) * 2;
      const d2 = Math.abs(p2 - 0.5) * 2;

      // Pyramid ridge height with flat-topped truncated diamond plateau
      const rawH = Math.min(d1, d2);
      const plateau = Math.min(1, Math.max(0, rawH / 0.72));
      const smoothPlateau = plateau * plateau * (3 - 2 * plateau);

      const grain = (hash2D(x * 2.1, y * 1.9) - 0.5) * 0.06;
      const hNorm = Math.min(1, Math.max(0, smoothPlateau + grain * (1 - smoothPlateau * 0.5)));

      // Darker patinated brass (#8f7031) in valleys -> champagne brass (#dab460) on tips
      colorData[idx] = Math.round(143 + (218 - 143) * hNorm);
      colorData[idx + 1] = Math.round(112 + (180 - 112) * hNorm);
      colorData[idx + 2] = Math.round(49 + (96 - 49) * hNorm);
      colorData[idx + 3] = 255;

      // Valleys are matte/rough, diamond peaks are burnished smoother
      const rVal = Math.round(248 - 82 * hNorm);
      roughData[idx] = rVal;
      roughData[idx + 1] = rVal;
      roughData[idx + 2] = rVal;
      roughData[idx + 3] = 255;

      const bVal = Math.round(hNorm * 255);
      bumpData[idx] = bVal;
      bumpData[idx + 1] = bVal;
      bumpData[idx + 2] = bVal;
      bumpData[idx + 3] = 255;
    }
  }

  return {
    map: makeDataTexture(colorData, w, h, {
      colorSpace: THREE.SRGBColorSpace,
      repeatX: 22,
      repeatY: 16,
    }),
    roughnessMap: makeDataTexture(roughData, w, h, { repeatX: 22, repeatY: 16 }),
    bumpMap: makeDataTexture(bumpData, w, h, { repeatX: 22, repeatY: 16 }),
  };
}

/**
 * Generates lengthwise brushed brass textures for the spring pocket clip.
 */
function createClipBrushedTextures() {
  const w = 256;
  const h = 512;
  const roughData = new Uint8Array(w * h * 4);
  const bumpData = new Uint8Array(w * h * 4);

  const streak = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const u = x / w;
    streak[x] =
      Math.sin(u * Math.PI * 2 * 64) * 0.25 +
      Math.sin(u * Math.PI * 2 * 130 + 0.8) * 0.2 +
      (hash2D(x, 42.7) - 0.5) * 0.55;
  }

  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const idx = (y * w + x) * 4;
      const mod = periodicNoise(u, v, 32, 6);
      const val = streak[x] * (0.65 + 0.35 * mod);

      const rVal = Math.max(170, Math.min(248, Math.round(210 - val * 32)));
      roughData[idx] = rVal;
      roughData[idx + 1] = rVal;
      roughData[idx + 2] = rVal;
      roughData[idx + 3] = 255;

      const bVal = Math.max(80, Math.min(176, Math.round(128 + val * 30)));
      bumpData[idx] = bVal;
      bumpData[idx + 1] = bVal;
      bumpData[idx + 2] = bVal;
      bumpData[idx + 3] = 255;
    }
  }

  return {
    roughnessMap: makeDataTexture(roughData, w, h),
    bumpMap: makeDataTexture(bumpData, w, h),
  };
}

/**
 * Generates fine polished gunmetal/rhodium turning micro-textures for the nib cone.
 */
function createGunmetalTextures() {
  const w = 256;
  const h = 256;
  const roughData = new Uint8Array(w * h * 4);
  const bumpData = new Uint8Array(w * h * 4);

  for (let y = 0; y < h; y++) {
    const v = y / h;
    const latheRing = Math.sin(v * Math.PI * 2 * 96) * 0.35 + (hash2D(11.1, y) - 0.5) * 0.45;
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const rVal = Math.max(175, Math.min(245, Math.round(212 - latheRing * 28)));
      roughData[idx] = rVal;
      roughData[idx + 1] = rVal;
      roughData[idx + 2] = rVal;
      roughData[idx + 3] = 255;

      const bVal = Math.max(96, Math.min(160, Math.round(128 + latheRing * 22)));
      bumpData[idx] = bVal;
      bumpData[idx + 1] = bVal;
      bumpData[idx + 2] = bVal;
      bumpData[idx + 3] = 255;
    }
  }

  return {
    roughnessMap: makeDataTexture(roughData, w, h),
    bumpMap: makeDataTexture(bumpData, w, h),
  };
}

/**
 * Helper to create a LatheGeometry aligned along the X axis (x = axial position).
 * Profile points are [xPos, radius] ordered from -X to +X.
 */
function createAxialLathe(profilePairs, radialSegments = 72) {
  const points = profilePairs.map(([xPos, radius]) => new THREE.Vector2(radius, xPos));
  const geo = new THREE.LatheGeometry(points, radialSegments);
  // Rotate Lathe Y axis onto +X axis: (x, y, z) -> (y, -x, z); rotateZ transforms existing welded normals cleanly
  geo.rotateZ(-Math.PI / 2);
  return geo;
}

/**
 * Builds one continuous solid swept BufferGeometry for the spring pocket clip:
 * anchored inside the tail collar at x = -0.542, arching smoothly over +Y,
 * tapering gracefully toward +X, and closing cleanly into a rounded ball-stud tip.
 */
function createSpringClipGeometry() {
  const spineCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-0.542, 0.0365, 0), // Root buried solidly inside collar ring
      new THREE.Vector3(-0.542, 0.0475, 0), // Stems radially out of collar
      new THREE.Vector3(-0.534, 0.0605, 0), // Smooth neck shoulder
      new THREE.Vector3(-0.506, 0.0688, 0), // Upper arch crest
      new THREE.Vector3(-0.452, 0.0700, 0), // Top spring spine
      new THREE.Vector3(-0.355, 0.0650, 0), // Gentle forward slope
      new THREE.Vector3(-0.258, 0.0566, 0), // Tapering approach
      new THREE.Vector3(-0.212, 0.0510, 0), // Dip toward barrel
      new THREE.Vector3(-0.194, 0.0496, 0), // Ball-stud belly center (bottom kisses 0.0440 barrel)
      new THREE.Vector3(-0.181, 0.0496, 0), // Ball-stud tip nose
    ],
    false,
    "centripetal",
    0.5,
  );

  const lengthSteps = 76;
  const radialSteps = 28;
  const ringVerts = radialSteps + 1;

  // Profile curves along normalized spine parameter s in [0, 1]
  function clipProfileAt(s) {
    // Base arm tapers cleanly from wide collar stem down to narrow neck before ball-stud
    let halfW;
    let halfH;
    let superExp;

    if (s <= 0.78) {
      const t = s / 0.78;
      // Slight base flare right at collar emergence (s < 0.14)
      const rootFlare = Math.max(0, 1 - s / 0.15);
      halfW = 0.0155 - 0.0063 * Math.pow(t, 0.9) + rootFlare * 0.0022;
      halfH = 0.0064 - 0.0024 * Math.pow(t, 0.75) + rootFlare * 0.0022;
      superExp = 3.8;
    } else if (s <= 0.89) {
      // Smooth transition from flat blade into swelled ball-stud
      const u = (s - 0.78) / 0.11;
      const smoothU = u * u * (3 - 2 * u);
      halfW = 0.0092 + (0.0112 - 0.0092) * smoothU;
      halfH = 0.0040 + (0.0064 - 0.0040) * smoothU;
      superExp = 3.8 + (2.0 - 3.8) * smoothU;
    } else {
      // Hemispherical/ellipsoidal closure of the ball-stud tip (nonzero radius floor avoids degenerate zero normals)
      const u = (s - 0.89) / 0.11;
      const dome = Math.max(0.002, Math.sqrt(Math.max(0, 1 - u * u)));
      halfW = 0.0112 * dome;
      halfH = 0.0064 * dome;
      superExp = 2.0;
    }

    return { halfW, halfH, superExp };
  }

  const positions = [];
  const uvs = [];
  const indices = [];

  const upRef = new THREE.Vector3(0, 0, 1);

  for (let i = 0; i <= lengthSteps; i++) {
    const s = i / lengthSteps;
    const center = spineCurve.getPointAt(s);
    const tangent = spineCurve.getTangentAt(s).normalize();
    // XY-plane normal pointing upward/outward (+Y when tangent is +X)
    const normal = new THREE.Vector3(-tangent.y, tangent.x, 0).normalize();
    const binormal = upRef; // +Z

    const { halfW, halfH, superExp } = clipProfileAt(s);
    const exp = 2 / superExp;

    for (let j = 0; j <= radialSteps; j++) {
      const frac = j / radialSteps;
      const theta = frac * Math.PI * 2;
      const ct = Math.cos(theta);
      const st = Math.sin(theta);

      const uShape = Math.sign(ct) * Math.pow(Math.abs(ct), exp);
      const vShape = Math.sign(st) * Math.pow(Math.abs(st), exp);

      // Subtle crown on the top surface and flat-ish underside for realistic stamped/machined clip
      const crown = vShape > 0 ? 1.0 + 0.08 * (1 - uShape * uShape) : 1.0;

      const px = center.x + binormal.x * (uShape * halfW) + normal.x * (vShape * halfH * crown);
      const py = center.y + binormal.y * (uShape * halfW) + normal.y * (vShape * halfH * crown);
      const pz = center.z + binormal.z * (uShape * halfW) + normal.z * (vShape * halfH * crown);

      positions.push(px, py, pz);
      uvs.push(frac, s);
    }
  }

  for (let i = 0; i < lengthSteps; i++) {
    const row0 = i * ringVerts;
    const row1 = (i + 1) * ringVerts;
    for (let j = 0; j < radialSteps; j++) {
      const a = row0 + j;
      const b = row1 + j;
      const c = row1 + j + 1;
      const d = row0 + j + 1;

      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  // Cap the buried root ring cleanly inside the collar and tip pole
  const rootCenter = spineCurve.getPointAt(0);
  const rootCapIndex = positions.length / 3;
  positions.push(rootCenter.x, rootCenter.y, rootCenter.z);
  uvs.push(0.5, 0);
  for (let j = 0; j < radialSteps; j++) {
    indices.push(rootCapIndex, j + 1, j);
  }

  const tipCenter = spineCurve.getPointAt(1);
  const tipCapIndex = positions.length / 3;
  positions.push(tipCenter.x, tipCenter.y, tipCenter.z);
  uvs.push(0.5, 1);
  const lastRingStart = lengthSteps * ringVerts;
  for (let j = 0; j < radialSteps; j++) {
    indices.push(tipCapIndex, lastRingStart + j, lastRingStart + j + 1);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Creates a photorealistic Machined Solid Brass Study Pen resting horizontally at y = 0.
 * Scale: 1 unit = 10 cm. Total length = 1.18 along X (-0.59 to +0.59), max radius = 0.044.
 *
 * @returns {THREE.Group}
 */
export function createBrassPen() {
  const penGroup = new THREE.Group();
  penGroup.name = "MachinedSolidBrassStudyPen";

  const brushedTex = createBrushedBrassTextures();
  const knurlTex = createKnurlTextures();
  const clipTex = createClipBrushedTextures();
  const gunmetalTex = createGunmetalTextures();

  // Machined Satin Brushed Brass
  const brassMat = new THREE.MeshPhysicalMaterial({
    color: 0xd4ad5a,
    map: brushedTex.map,
    roughnessMap: brushedTex.roughnessMap,
    bumpMap: brushedTex.bumpMap,
    bumpScale: 0.0008,
    metalness: 0.96,
    roughness: 0.27, // multiplied by roughnessMap (~0.88 mean) -> ~0.24 effective
    anisotropy: 0.65,
    anisotropyRotation: Math.PI / 2,
    clearcoat: 0.1,
    clearcoatRoughness: 0.18,
  });

  // Aged patina inside the center waist chamfer seam
  const seamPatinaMat = new THREE.MeshPhysicalMaterial({
    color: 0x9d7c38,
    roughnessMap: brushedTex.roughnessMap,
    metalness: 0.9,
    roughness: 0.46,
    clearcoat: 0.02,
  });

  // Fine diamond-knurled brass grip section
  const knurledGripMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, // driven by knurl color map (#8f7031 grooves -> #dab460 tips)
    map: knurlTex.map,
    roughnessMap: knurlTex.roughnessMap,
    bumpMap: knurlTex.bumpMap,
    bumpScale: 0.0045,
    metalness: 0.94,
    roughness: 0.34,
    anisotropy: 0.2,
    clearcoat: 0.06,
    clearcoatRoughness: 0.26,
  });

  // Spring-tempered brass pocket clip & mounting collar
  const clipBrassMat = new THREE.MeshPhysicalMaterial({
    color: 0xd7b160,
    roughnessMap: clipTex.roughnessMap,
    bumpMap: clipTex.bumpMap,
    bumpScale: 0.0006,
    metalness: 0.96,
    roughness: 0.24,
    anisotropy: 0.55,
    anisotropyRotation: Math.PI / 2,
    clearcoat: 0.12,
    clearcoatRoughness: 0.15,
  });

  // Polished dark rhodium / gunmetal steel nib collar & tip cone
  const gunmetalTipMat = new THREE.MeshPhysicalMaterial({
    color: 0x303338,
    roughnessMap: gunmetalTex.roughnessMap,
    bumpMap: gunmetalTex.bumpMap,
    bumpScale: 0.0003,
    metalness: 0.95,
    roughness: 0.18,
    clearcoat: 0.14,
    clearcoatRoughness: 0.1,
  });

  // Polished iridium / tungsten-steel roller ball
  const iridiumBallMat = new THREE.MeshPhysicalMaterial({
    color: 0x9aa0aa,
    metalness: 0.98,
    roughness: 0.07,
    clearcoat: 0.25,
    clearcoatRoughness: 0.05,
  });

  const radialSegments = 72;

  // 1. Tail finial & rear barrel (x = -0.5900 .. -0.0410)
  const tailBarrelGeo = createAxialLathe(
    [
      [-0.5900, 0.0000],
      [-0.5900, 0.0335],
      [-0.5885, 0.0358],
      [-0.5830, 0.0415],
      [-0.5800, 0.0428],
      [-0.5620, 0.0428],
      [-0.5590, 0.0408],
      [-0.5580, 0.0365],
      [-0.5260, 0.0365],
      [-0.5250, 0.0418],
      [-0.5210, 0.0440],
      [-0.2800, 0.0440],
      [-0.0450, 0.0440],
      [-0.0410, 0.0416],
    ],
    radialSegments,
  );
  const tailBarrelMesh = new THREE.Mesh(tailBarrelGeo, brassMat);
  tailBarrelMesh.name = "TailAndRearBarrel";

  // 2. Micro-chamfered center waist seam (x = -0.0410 .. -0.0370)
  const waistSeamGeo = createAxialLathe(
    [
      [-0.0410, 0.0416],
      [-0.0398, 0.0407],
      [-0.0382, 0.0407],
      [-0.0370, 0.0416],
    ],
    radialSegments,
  );
  const waistSeamMesh = new THREE.Mesh(waistSeamGeo, seamPatinaMat);
  waistSeamMesh.name = "CenterWaistSeam";

  // 3. Front barrel (x = -0.0370 .. +0.2600)
  const frontBarrelGeo = createAxialLathe(
    [
      [-0.0370, 0.0416],
      [-0.0330, 0.0440],
      [0.1100, 0.0440],
      [0.2520, 0.0440],
      [0.2575, 0.0404],
      [0.2588, 0.0384],
      [0.2600, 0.0390],
    ],
    radialSegments,
  );
  const frontBarrelMesh = new THREE.Mesh(frontBarrelGeo, brassMat);
  frontBarrelMesh.name = "FrontBarrel";

  // 4. Stepped micro-knurled grip section (x = +0.2600 .. +0.4400, r = 0.0390)
  const knurledGripGeo = createAxialLathe(
    [
      [0.2600, 0.0390],
      [0.2620, 0.0390],
      [0.3500, 0.0390],
      [0.4380, 0.0390],
      [0.4400, 0.0390],
    ],
    radialSegments,
  );
  const knurledGripMesh = new THREE.Mesh(knurledGripGeo, knurledGripMat);
  knurledGripMesh.name = "KnurledGripSection";

  // 5. Smoothly tapered brass cone (x = +0.4400 .. +0.5400)
  const brassConeGeo = createAxialLathe(
    [
      [0.4400, 0.0390],
      [0.4412, 0.0384],
      [0.4435, 0.0393],
      [0.4470, 0.0386],
      [0.4750, 0.0328],
      [0.5050, 0.0258],
      [0.5350, 0.0184],
      [0.5385, 0.0176],
      [0.5400, 0.0168],
    ],
    radialSegments,
  );
  const brassConeMesh = new THREE.Mesh(brassConeGeo, brassMat);
  brassConeMesh.name = "TaperedBrassCone";

  // 6. Precision dark-gunmetal/steel nib collar & rollerball housing cone (x = +0.5400 .. +0.5872)
  const gunmetalTipGeo = createAxialLathe(
    [
      [0.5400, 0.0168],
      [0.5415, 0.0174],
      [0.5515, 0.0174],
      [0.5535, 0.0165],
      [0.5540, 0.0118],
      [0.5680, 0.0118],
      [0.5695, 0.0112],
      [0.5855, 0.0046],
      [0.5872, 0.0038],
      [0.5872, 0.0026],
    ],
    radialSegments,
  );
  const gunmetalTipMesh = new THREE.Mesh(gunmetalTipGeo, gunmetalTipMat);
  gunmetalTipMesh.name = "GunmetalNibCollarAndTip";

  // 7. Iridium roller point (centered at x = +0.5865, r = 0.0035 -> tip apex at +0.5900)
  const rollerBallGeo = new THREE.SphereGeometry(0.0035, 32, 24);
  const rollerBallMesh = new THREE.Mesh(rollerBallGeo, iridiumBallMat);
  rollerBallMesh.position.set(0.5865, 0, 0);
  rollerBallMesh.name = "IridiumRollerPoint";

  // 8. Pocket-clip mounting collar ring seated tightly in the finial collar groove
  const clipCollarGeo = createAxialLathe(
    [
      [-0.5580, 0.0363],
      [-0.5580, 0.0426],
      [-0.5565, 0.0440],
      [-0.5275, 0.0440],
      [-0.5260, 0.0426],
      [-0.5260, 0.0363],
    ],
    radialSegments,
  );
  const clipCollarMesh = new THREE.Mesh(clipCollarGeo, clipBrassMat);
  clipCollarMesh.name = "PocketClipCollarRing";

  // 9. Continuous solid spring pocket clip stemming out of the collar ring
  const springClipGeo = createSpringClipGeometry();
  const springClipMesh = new THREE.Mesh(springClipGeo, clipBrassMat);
  springClipMesh.name = "SpringPocketClip";

  penGroup.add(
    tailBarrelMesh,
    waistSeamMesh,
    frontBarrelMesh,
    knurledGripMesh,
    brassConeMesh,
    gunmetalTipMesh,
    rollerBallMesh,
    clipCollarMesh,
    springClipMesh,
  );

  penGroup.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });

  // Compute bounding box and rest the pen cleanly at y = 0, centered on X/Z
  penGroup.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(penGroup);
  const center = new THREE.Vector3();
  box.getCenter(center);

  penGroup.position.x -= center.x;
  penGroup.position.z -= center.z;
  penGroup.position.y -= box.min.y;
  penGroup.updateMatrixWorld(true);

  return penGroup;
}

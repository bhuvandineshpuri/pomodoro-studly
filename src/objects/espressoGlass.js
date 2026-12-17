import * as THREE from "three";

// Scale: 1 unit = 10 cm. +Y is up, +Z is front, +X is right.
const GLASS_HEIGHT = 0.62;
const OUTER_BASE_RADIUS = 0.205;
const OUTER_RIM_RADIUS = 0.265;
const INNER_FLOOR_Y = 0.068;
const BODY_WALL_THICKNESS = 0.022;
const LIP_WALL_THICKNESS = 0.0212;
const LIP_RADIUS = LIP_WALL_THICKNESS * 0.5; // ~0.0106–0.011 rounded drinking lip
const BASE_BEVEL_HEIGHT = 0.016;
const BASE_BEVEL_INSET = 0.015;
const INNER_FILLET_HEIGHT = 0.028;

const LIQUID_SURFACE_Y = 0.43;
const MENISCUS_HEIGHT = 0.011;
const LIQUID_CLEARANCE = 0.0004;
const RADIAL_SEGMENTS = 96;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Continuous outer wall radius of the tapered, subtly waisted borosilicate tumbler.
 * Defined smoothly across [0, GLASS_HEIGHT] so base bevel and lip arc meet cleanly.
 */
function outerWallRadiusAtY(y) {
  const u = clamp(y / GLASS_HEIGHT, 0, 1);
  const rimAnchor = OUTER_RIM_RADIUS + 0.0014;
  const baseCurve = OUTER_BASE_RADIUS + (rimAnchor - OUTER_BASE_RADIUS) * (0.65 * u + 0.35 * u * u);
  const waistPull = -0.0065 * Math.sin(Math.PI * Math.pow(u, 0.85));
  return baseCurve + waistPull;
}

/**
 * Explicit outer radius helper including the bottom bevel and top drinking-lip arc.
 */
function outerRadiusAtY(y) {
  const yLipBase = GLASS_HEIGHT - LIP_RADIUS;
  if (y <= 0) {
    return OUTER_BASE_RADIUS - BASE_BEVEL_INSET;
  }
  if (y < BASE_BEVEL_HEIGHT) {
    const t = clamp(y / BASE_BEVEL_HEIGHT, 0, 1);
    const arc = Math.sqrt(Math.max(0, 1 - (1 - t) * (1 - t)));
    const rStart = OUTER_BASE_RADIUS - BASE_BEVEL_INSET;
    const rEnd = outerWallRadiusAtY(BASE_BEVEL_HEIGHT);
    return rStart + (rEnd - rStart) * arc;
  }
  if (y <= yLipBase) {
    return outerWallRadiusAtY(y);
  }
  const tLip = clamp((y - yLipBase) / LIP_RADIUS, 0, 1);
  const rOutTop = outerWallRadiusAtY(yLipBase);
  const rInTop = rOutTop - wallThicknessAtY(yLipBase);
  const lipCenterR = 0.5 * (rOutTop + rInTop);
  const lipHalf = 0.5 * (rOutTop - rInTop);
  return lipCenterR + lipHalf * Math.sqrt(Math.max(0, 1 - tLip * tLip));
}

function wallThicknessAtY(y) {
  const yLipBase = GLASS_HEIGHT - LIP_RADIUS;
  const lipTaper = smoothstep(0.46, yLipBase, y);
  return BODY_WALL_THICKNESS - (BODY_WALL_THICKNESS - LIP_WALL_THICKNESS) * lipTaper;
}

const FILLET_TOP_Y = INNER_FLOOR_Y + INNER_FILLET_HEIGHT;
const INNER_FILLET_TOP_R = outerWallRadiusAtY(FILLET_TOP_Y) - wallThicknessAtY(FILLET_TOP_Y);
const INNER_FLOOR_FLAT_R = INNER_FILLET_TOP_R - INNER_FILLET_HEIGHT;

/**
 * Explicit inner cavity radius helper from innerFloorY up to the lip base,
 * including the rounded bottom fillet so glass and liquid share the exact surface.
 */
function innerRadiusAtY(y) {
  const yLipBase = GLASS_HEIGHT - LIP_RADIUS;
  if (y <= INNER_FLOOR_Y) {
    return INNER_FLOOR_FLAT_R;
  }
  if (y < FILLET_TOP_Y) {
    const t = clamp((y - INNER_FLOOR_Y) / INNER_FILLET_HEIGHT, 0, 1);
    const arc = Math.sqrt(Math.max(0, 1 - (1 - t) * (1 - t)));
    return INNER_FLOOR_FLAT_R + (INNER_FILLET_TOP_R - INNER_FLOOR_FLAT_R) * arc;
  }
  const clampedY = Math.min(y, yLipBase);
  return outerWallRadiusAtY(clampedY) - wallThicknessAtY(clampedY);
}

/**
 * Deterministic periodic 2D value noise for seamless cylindrical textures.
 */
function periodicHash(ix, iy, period, seed) {
  const px = ((ix % period) + period) % period;
  const py = ((iy % period) + period) % period;
  let n = px * 374761393 + py * 668265263 + seed * 1442695041;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function periodicNoise(u, v, period, seed) {
  const x = u * period;
  const y = v * period;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const n00 = periodicHash(ix, iy, period, seed);
  const n10 = periodicHash(ix + 1, iy, period, seed);
  const n01 = periodicHash(ix, iy + 1, period, seed);
  const n11 = periodicHash(ix + 1, iy + 1, period, seed);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function periodicFbm(u, v, basePeriod, octaves, seed, uScale = 1, vScale = 1) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += amp * periodicNoise((u * uScale) % 1, (v * vScale) % 1, p, seed + o * 97);
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

function configureScalarMap(tex, repeatU, repeatV) {
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatU, repeatV);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates ultra-subtle borosilicate glass micro-polish roughness & bump DataTextures.
 * Uses DataTexture so the module works cleanly in both browser and headless Node environments.
 */
function createGlassMicroTextures(size = 256) {
  const roughData = new Uint8Array(size * size * 4);
  const bumpData = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;

      // Subtle vertical draw-polish streaks + isotropic micro-grain
      const streak = periodicFbm(u, v, 16, 3, 101, 2, 1);
      const grain = periodicFbm(u, v, 32, 3, 211, 1, 1);
      const roughVal = Math.round(230 + 25 * (0.55 * grain + 0.45 * streak));
      const bumpVal = Math.round(128 + 38 * (streak - 0.5) + 22 * (grain - 0.5));

      roughData[idx] = roughVal;
      roughData[idx + 1] = roughVal;
      roughData[idx + 2] = roughVal;
      roughData[idx + 3] = 255;

      bumpData[idx] = bumpVal;
      bumpData[idx + 1] = bumpVal;
      bumpData[idx + 2] = bumpVal;
      bumpData[idx + 3] = 255;
    }
  }

  const roughnessMap = configureScalarMap(
    new THREE.DataTexture(roughData, size, size, THREE.RGBAFormat),
    3,
    2,
  );
  const bumpMap = configureScalarMap(
    new THREE.DataTexture(bumpData, size, size, THREE.RGBAFormat),
    3,
    2,
  );

  return { roughnessMap, bumpMap };
}

/**
 * Generates ultra-gentle surface micro-shimmer maps for the cold-brew tea.
 */
function createTeaMicroTextures(size = 256) {
  const roughData = new Uint8Array(size * size * 4);
  const bumpData = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;

      const swirl = periodicFbm(u, v, 8, 4, 307, 1, 1);
      const ripple = periodicFbm(u, v, 24, 2, 419, 1, 1);
      const roughVal = Math.round(238 + 17 * swirl);
      const bumpVal = Math.round(128 + 34 * (swirl - 0.5) + 18 * (ripple - 0.5));

      roughData[idx] = roughVal;
      roughData[idx + 1] = roughVal;
      roughData[idx + 2] = roughVal;
      roughData[idx + 3] = 255;

      bumpData[idx] = bumpVal;
      bumpData[idx + 1] = bumpVal;
      bumpData[idx + 2] = bumpVal;
      bumpData[idx + 3] = 255;
    }
  }

  const roughnessMap = configureScalarMap(
    new THREE.DataTexture(roughData, size, size, THREE.RGBAFormat),
    2,
    2,
  );
  const bumpMap = configureScalarMap(
    new THREE.DataTexture(bumpData, size, size, THREE.RGBAFormat),
    2,
    2,
  );

  return { roughnessMap, bumpMap };
}

/**
 * Generates a subtle refractive amber caustic + charcoal contact AO disk texture.
 */
function createContactShadowTexture(size = 128) {
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) * 0.5;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const r = Math.sqrt(dx * dx + dy * dy);
      const idx = (y * size + x) * 4;

      if (r >= 1.0) {
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 0;
        continue;
      }

      // Warm amber caustic pool under center, soft dark contact ring under base bevel (r ~ 0.82)
      const causticWeight = Math.exp(-Math.pow(r / 0.42, 2.0)) * 0.55;
      const contactRing = Math.exp(-Math.pow((r - 0.84) / 0.14, 2.0));
      const baseShadow = (1.0 - smoothstep(0.68, 1.0, r)) * 0.45;
      const shadowAlpha = clamp(contactRing * 0.24 + baseShadow * 0.18 + causticWeight * 0.10, 0, 1);

      const mixCaustic = clamp(causticWeight / (causticWeight + contactRing * 0.8 + 0.001), 0, 1);
      const red = Math.round(24 + mixCaustic * 155);
      const green = Math.round(28 + mixCaustic * 52);
      const blue = Math.round(32 - mixCaustic * 16);

      data[idx] = red;
      data[idx + 1] = green;
      data[idx + 2] = blue;
      data[idx + 3] = Math.round(shadowAlpha * 255);
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Welds normal vectors across the phi=0 / phi=2PI lathe seam and normalizes all normals.
 */
function weldLatheSeamNormals(geometry, pointsCount, segments) {
  const normalAttr = geometry.attributes.normal;
  const stride = pointsCount;
  const tmp = new THREE.Vector3();
  const tmp2 = new THREE.Vector3();

  for (let j = 0; j < stride; j++) {
    const i0 = j;
    const iLast = segments * stride + j;
    tmp.fromBufferAttribute(normalAttr, i0);
    tmp2.fromBufferAttribute(normalAttr, iLast);
    tmp.add(tmp2);
    if (tmp.lengthSq() > 1e-12) {
      tmp.normalize();
      normalAttr.setXYZ(i0, tmp.x, tmp.y, tmp.z);
      normalAttr.setXYZ(iLast, tmp.x, tmp.y, tmp.z);
    }
  }

  for (let k = 0; k < normalAttr.count; k++) {
    tmp.fromBufferAttribute(normalAttr, k);
    if (tmp.lengthSq() > 1e-12) {
      tmp.normalize();
      normalAttr.setXYZ(k, tmp.x, tmp.y, tmp.z);
    }
  }
  normalAttr.needsUpdate = true;
}

/**
 * Builds the single continuous closed revolved LatheGeometry for the borosilicate tumbler.
 */
function buildGlassVesselGeometry() {
  const points = [];
  const yLipBase = GLASS_HEIGHT - LIP_RADIUS;

  // 1. Outer center at y = 0 -> flat resting pad
  points.push(new THREE.Vector2(0, 0));
  const rPadEdge = OUTER_BASE_RADIUS - BASE_BEVEL_INSET;
  points.push(new THREE.Vector2(rPadEdge * 0.5, 0));
  points.push(new THREE.Vector2(rPadEdge, 0));

  // 2. Smooth base bevel up to BASE_BEVEL_HEIGHT
  const bevelSteps = 8;
  for (let i = 1; i <= bevelSteps; i++) {
    const t = i / bevelSteps;
    const y = BASE_BEVEL_HEIGHT * (1 - Math.cos(t * Math.PI * 0.5));
    points.push(new THREE.Vector2(outerRadiusAtY(y), y));
  }

  // 3. Outer wall up to lip base
  const wallSteps = 44;
  for (let i = 1; i <= wallSteps; i++) {
    const t = i / wallSteps;
    const y = BASE_BEVEL_HEIGHT + (yLipBase - BASE_BEVEL_HEIGHT) * t;
    points.push(new THREE.Vector2(outerRadiusAtY(y), y));
  }

  // 4. Rounded drinking lip arc peaking at y = GLASS_HEIGHT (0.62)
  const rOutLip = outerRadiusAtY(yLipBase);
  const rInLip = innerRadiusAtY(yLipBase);
  const lipCenterR = 0.5 * (rOutLip + rInLip);
  const lipRx = 0.5 * (rOutLip - rInLip);
  const lipRy = GLASS_HEIGHT - yLipBase;
  const lipSteps = 14;
  for (let i = 1; i <= lipSteps; i++) {
    const theta = (i / lipSteps) * Math.PI;
    const r = lipCenterR + lipRx * Math.cos(theta);
    const y = yLipBase + lipRy * Math.sin(theta);
    points.push(new THREE.Vector2(r, y));
  }

  // 5. Inner wall down from lip base to FILLET_TOP_Y
  for (let i = 1; i <= wallSteps; i++) {
    const t = i / wallSteps;
    const y = yLipBase - (yLipBase - FILLET_TOP_Y) * t;
    points.push(new THREE.Vector2(innerRadiusAtY(y), y));
  }

  // 6. Rounded inner floor fillet down to (rFloorFlat, INNER_FLOOR_Y)
  const filletSteps = 12;
  for (let i = 1; i <= filletSteps; i++) {
    const theta = (1 - i / filletSteps) * (Math.PI * 0.5);
    const y = INNER_FLOOR_Y + INNER_FILLET_HEIGHT * (1 - Math.cos(theta));
    points.push(new THREE.Vector2(innerRadiusAtY(y), y));
  }

  // 7. Flat inner floor to inner center (0, INNER_FLOOR_Y)
  points.push(new THREE.Vector2(INNER_FLOOR_FLAT_R * 0.5, INNER_FLOOR_Y));
  points.push(new THREE.Vector2(0, INNER_FLOOR_Y));

  const geometry = new THREE.LatheGeometry(points, RADIAL_SEGMENTS);
  weldLatheSeamNormals(geometry, points.length, RADIAL_SEGMENTS);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Builds the custom indexed BufferGeometry for the cold-brew tea liquid volume
 * and returns an updater function that keeps the liquid level horizontal under tilt.
 */
function buildLiquidGeometryAndUpdater() {
  const BOTTOM_FLAT_RINGS = 3;
  const FILLET_RINGS = 10;
  const SIDE_WALL_RINGS = 24;
  const TOP_RINGS = 18;

  // Profile ring counts per meridian (bottom-up -> side-wall -> top-rim -> top-center):
  // Note: side-wall top and top-surface outer edge are separate rings at the exact same
  // coordinates so normals remain crisp at the concave meniscus contact line.
  const BOTTOM_SIDE_COUNT = 1 + BOTTOM_FLAT_RINGS + FILLET_RINGS + SIDE_WALL_RINGS;
  const TOP_COUNT = TOP_RINGS + 1;
  const RINGS_PER_MERIDIAN = BOTTOM_SIDE_COUNT + TOP_COUNT;
  const MERIDIAN_COUNT = RADIAL_SEGMENTS + 1;
  const VERTEX_COUNT = MERIDIAN_COUNT * RINGS_PER_MERIDIAN;

  const positions = new Float32Array(VERTEX_COUNT * 3);
  const normals = new Float32Array(VERTEX_COUNT * 3);
  const uvs = new Float32Array(VERTEX_COUNT * 2);
  const indices = [];

  for (let i = 0; i <= RADIAL_SEGMENTS; i++) {
    const u = i / RADIAL_SEGMENTS;
    for (let j = 0; j < RINGS_PER_MERIDIAN; j++) {
      const idx = i * RINGS_PER_MERIDIAN + j;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = j / (RINGS_PER_MERIDIAN - 1);
    }
  }

  // Emit triangles for bottom + fillet + side wall (0 .. BOTTOM_SIDE_COUNT - 2)
  // and separately for top surface (BOTTOM_SIDE_COUNT .. RINGS_PER_MERIDIAN - 2),
  // skipping zero-area degenerate triangles at the two center poles.
  const emitBandIndices = (jStart, jEnd, skipFirstPole, skipLastPole) => {
    for (let i = 0; i < RADIAL_SEGMENTS; i++) {
      for (let j = jStart; j < jEnd; j++) {
        const a = i * RINGS_PER_MERIDIAN + j;
        const b = (i + 1) * RINGS_PER_MERIDIAN + j;
        const c = (i + 1) * RINGS_PER_MERIDIAN + (j + 1);
        const d = i * RINGS_PER_MERIDIAN + (j + 1);

        const isFirstPole = skipFirstPole && j === jStart;
        const isLastPole = skipLastPole && j === jEnd - 1;

        if (!isFirstPole) {
          indices.push(a, b, d);
        }
        if (!isLastPole) {
          indices.push(c, d, b);
        }
      }
    }
  };

  emitBandIndices(0, BOTTOM_SIDE_COUNT - 1, true, false);
  emitBandIndices(BOTTOM_SIDE_COUNT, RINGS_PER_MERIDIAN - 1, false, true);

  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));

  const yWallCeiling = GLASS_HEIGHT - LIP_RADIUS - 0.002;
  const rFloorEdge = Math.max(0.005, INNER_FLOOR_FLAT_R - LIQUID_CLEARANCE);
  const yBottomFloor = INNER_FLOOR_Y + LIQUID_CLEARANCE;

  const updateForLocalUp = (localUp) => {
    const ux = localUp.x;
    const uy = Math.max(localUp.y, 0.18);
    const uz = localUp.z;

    for (let i = 0; i <= RADIAL_SEGMENTS; i++) {
      const phi = (i / RADIAL_SEGMENTS) * Math.PI * 2;
      const sinPhi = Math.sin(phi);
      const cosPhi = Math.cos(phi);
      const slopeFactor = ux * sinPhi + uz * cosPhi;

      // Solve where the horizontal surface + meniscus intersects the glass inner wall
      let yWallTop = LIQUID_SURFACE_Y + MENISCUS_HEIGHT;
      for (let iter = 0; iter < 5; iter++) {
        const yClamped = clamp(yWallTop, yBottomFloor + 0.004, yWallCeiling);
        const rTry = Math.max(0.01, innerRadiusAtY(yClamped) - LIQUID_CLEARANCE);
        yWallTop = (uy * LIQUID_SURFACE_Y - rTry * slopeFactor) / uy + MENISCUS_HEIGHT;
      }
      yWallTop = clamp(yWallTop, yBottomFloor + 0.014, yWallCeiling);
      const rWallTop = Math.max(0.01, innerRadiusAtY(yWallTop) - LIQUID_CLEARANCE);

      const baseOffset = i * RINGS_PER_MERIDIAN;
      let cursor = 0;

      const writeVertex = (r, y) => {
        const vIdx = (baseOffset + cursor) * 3;
        positions[vIdx] = r * sinPhi;
        positions[vIdx + 1] = y;
        positions[vIdx + 2] = r * cosPhi;
        cursor++;
      };

      // Bottom center pole + concentric flat floor rings
      writeVertex(0, yBottomFloor);
      for (let k = 1; k <= BOTTOM_FLAT_RINGS; k++) {
        writeVertex((k / BOTTOM_FLAT_RINGS) * rFloorEdge, yBottomFloor);
      }

      // Rounded bottom fillet rings matching container innerRadiusAtY(y)
      for (let k = 1; k <= FILLET_RINGS; k++) {
        const theta = (k / FILLET_RINGS) * (Math.PI * 0.5);
        const yTarget = INNER_FLOOR_Y + INNER_FILLET_HEIGHT * (1 - Math.cos(theta));
        const y = clamp(yTarget, yBottomFloor, yWallTop - 0.003);
        const r = Math.max(0, innerRadiusAtY(y) - LIQUID_CLEARANCE);
        writeVertex(r, y);
      }

      // Side wall rings up to exact meniscus contact line
      const ySideStart = Math.min(FILLET_TOP_Y, yWallTop - 0.003);
      for (let k = 1; k <= SIDE_WALL_RINGS; k++) {
        const s = k / SIDE_WALL_RINGS;
        const y = ySideStart + (yWallTop - ySideStart) * s;
        const r = Math.max(0, innerRadiusAtY(y) - LIQUID_CLEARANCE);
        writeVertex(r, y);
      }

      // Top liquid surface from outer meniscus contact inward to center pole
      for (let k = 0; k <= TOP_RINGS; k++) {
        const t = k / TOP_RINGS;
        // Pack rings near rho = 1 for smooth concave capillary meniscus curvature
        const rho = k === TOP_RINGS ? 0 : 1 - Math.pow(t, 1.65);
        const r = rho * rWallTop;
        const distFromWall = (1 - rho) * rWallTop;
        const centerSmooth = smoothstep(0, 0.18, rho);
        const meniscus = MENISCUS_HEIGHT * Math.exp(-distFromWall / 0.022) * centerSmooth;
        const yPlane = (uy * LIQUID_SURFACE_Y - r * slopeFactor) / uy;
        const y = clamp(yPlane + meniscus, yBottomFloor + 0.001, yWallCeiling);
        writeVertex(r, y);
      }
    }

    geometry.attributes.position.needsUpdate = true;
    geometry.computeVertexNormals();
    weldLatheSeamNormals(geometry, RINGS_PER_MERIDIAN, RADIAL_SEGMENTS);

    // Ensure exact pole normals at bottom center and top center
    const normalAttr = geometry.attributes.normal;
    for (let i = 0; i <= RADIAL_SEGMENTS; i++) {
      const base = i * RINGS_PER_MERIDIAN;
      normalAttr.setXYZ(base, 0, -1, 0);
      normalAttr.setXYZ(base + RINGS_PER_MERIDIAN - 1, ux, uy, uz);
    }
    normalAttr.needsUpdate = true;

    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  };

  updateForLocalUp(new THREE.Vector3(0, 1, 0));

  return { geometry, updateForLocalUp };
}

/**
 * Creates the Clear Borosilicate Glass Tumbler with Amber Cold-Brew Tea.
 * Resting bottom at y = 0.000, centered on X/Z at (0, 0).
 */
export function createEspressoGlass() {
  const group = new THREE.Group();
  group.name = "espressoGlass";

  const glassTextures = createGlassMicroTextures(256);
  const teaTextures = createTeaMicroTextures(256);
  const shadowTexture = createContactShadowTexture(128);

  const liquidPlaneUniform = { value: new THREE.Vector3(0, 1, 0) };
  const liquidHeightUniform = { value: LIQUID_SURFACE_Y };

  // 1. Glass Vessel Material (Clear Borosilicate, IOR 1.50, standard NormalBlending)
  const glassMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    metalness: 0.0,
    roughness: 0.02,
    roughnessMap: glassTextures.roughnessMap,
    bumpMap: glassTextures.bumpMap,
    bumpScale: 0.00012,
    transmission: 1.0,
    ior: 1.50,
    thickness: 0.16,
    attenuationColor: new THREE.Color(0xdbe6e2),
    attenuationDistance: 1.8,
    envMapIntensity: 1.15,
    specularIntensity: 1.0,
    transparent: false,
    blending: THREE.NormalBlending,
  });

  glassMaterial.customProgramCacheKey = () => "borosilicate-glass-edge-v2";
  glassMaterial.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <dithering_fragment>",
      `float edgeNdotV = abs( dot( normalize( nonPerturbedNormal ), normalize( vViewPosition ) ) );
float edgeFresnel = pow( clamp( 1.0 - edgeNdotV, 0.0, 1.0 ), 2.3 );
// Deepened soft charcoal-slate grazing edge so rim and outer wall pop cleanly against bright windows
vec3 darkGlassEdge = vec3( 0.06, 0.08, 0.09 );
gl_FragColor.rgb = mix( gl_FragColor.rgb, darkGlassEdge, edgeFresnel * 0.50 );
#include <dithering_fragment>`
    );
  };

  // 2. Deep Espresso / Dark Roasted Cold-Brew Coffee (opaque to transmission pass so glassVessel refracts it)
  const liquidMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x1a0904,
    metalness: 0.0,
    roughness: 0.035,
    roughnessMap: teaTextures.roughnessMap,
    bumpMap: teaTextures.bumpMap,
    bumpScale: 0.00008,
    transmission: 0.0,
    transparent: false,
    ior: 1.34,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    envMapIntensity: 1.2,
    specularIntensity: 1.0,
  });

  liquidMaterial.customProgramCacheKey = () => "espresso-beer-lambert-v2";
  liquidMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uLiquidPlaneNormal = liquidPlaneUniform;
    shader.uniforms.uLiquidSurfaceY = liquidHeightUniform;

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vLiquidLocalPos;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vLiquidLocalPos = position;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vLiquidLocalPos;
uniform vec3 uLiquidPlaneNormal;
uniform float uLiquidSurfaceY;`
      )
      .replace(
        "#include <opaque_fragment>",
        `float teaNdotV = abs( dot( normalize( normal ), normalize( vViewPosition ) ) );
float teaGrazing = pow( clamp( 1.0 - teaNdotV, 0.0, 1.0 ), 2.1 );

float planeDist = dot( vLiquidLocalPos - vec3( 0.0, uLiquidSurfaceY, 0.0 ), normalize( uLiquidPlaneNormal ) );
float topMeniscusBand = smoothstep( -0.035, 0.008, planeDist );
float meniscusCrest = smoothstep( -0.004, 0.011, planeDist );
float radialFrac = length( vLiquidLocalPos.xz );
float rimProximity = smoothstep( 0.11, 0.215, radialFrac );
float bottomBounceBand = 1.0 - smoothstep( 0.068, 0.098, vLiquidLocalPos.y );

// Beer-Lambert translucent amber-caramel tones (#8a3609 and #b35214 in linear RGB)
vec3 amberDeep = vec3( 0.254, 0.037, 0.0027 );
vec3 amberCaramel = vec3( 0.451, 0.084, 0.0070 );
vec3 subsurfaceAmber = mix( amberDeep, amberCaramel, meniscusCrest * rimProximity );

float rimGlowWeight = clamp(
  teaGrazing * 0.56 +
  topMeniscusBand * rimProximity * 0.78 +
  bottomBounceBand * teaGrazing * 0.42,
  0.0,
  1.0
);
float lightEnergy = clamp( length( totalDiffuse + totalSpecular * 0.3 ) + 0.42, 0.42, 1.45 );
outgoingLight = mix( outgoingLight, subsurfaceAmber * lightEnergy, rimGlowWeight * 0.76 );
outgoingLight += subsurfaceAmber * ( topMeniscusBand * rimProximity * teaGrazing * 0.26 );

#include <opaque_fragment>`
      );
  };

  // 3. Meshes
  const glassGeometry = buildGlassVesselGeometry();
  const glassVessel = new THREE.Mesh(glassGeometry, glassMaterial);
  glassVessel.name = "glassVessel";
  glassVessel.renderOrder = 2;
  glassVessel.castShadow = false;
  glassVessel.receiveShadow = true;

  const { geometry: liquidGeometry, updateForLocalUp } = buildLiquidGeometryAndUpdater();
  const liquidVolume = new THREE.Mesh(liquidGeometry, liquidMaterial);
  liquidVolume.name = "liquidVolume";
  liquidVolume.renderOrder = 1;
  liquidVolume.castShadow = true;
  liquidVolume.receiveShadow = true;

  // Subtle refractive caustic + contact AO disk under the resting base (within rim footprint)
  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: shadowTexture,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const contactShadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.22, 64),
    contactShadowMat,
  );
  contactShadow.name = "contactShadow";
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.0004;
  contactShadow.renderOrder = 0;
  contactShadow.castShadow = false;
  contactShadow.receiveShadow = false;

  group.add(contactShadow);
  group.add(liquidVolume);
  group.add(glassVessel);

  // Level-keeping controller when the container tilts or moves
  const _tmpQuat = new THREE.Quaternion();
  const _invQuat = new THREE.Quaternion();
  const _localUp = new THREE.Vector3(0, 1, 0);
  const _lastLocalUp = new THREE.Vector3(0, 1, 0);

  const keepLiquidLevel = (worldQuaternion) => {
    const q = worldQuaternion || group.getWorldQuaternion(_tmpQuat);
    _invQuat.copy(q).invert();
    _localUp.set(0, 1, 0).applyQuaternion(_invQuat).normalize();

    if (_localUp.distanceToSquared(_lastLocalUp) < 1e-10) {
      return;
    }
    _lastLocalUp.copy(_localUp);
    liquidPlaneUniform.value.copy(_localUp);

    const tiltAngle = Math.acos(clamp(_localUp.y, -1, 1));
    const shadowFade = clamp(1 - tiltAngle / 0.14, 0, 1);
    contactShadowMat.opacity = 0.88 * shadowFade;
    contactShadow.visible = shadowFade > 0.01;

    updateForLocalUp(_localUp);
  };

  group.userData = {
    glassVessel,
    liquidVolume,
    contactShadow,
    outerRadiusAtY,
    innerRadiusAtY,
    keepLiquidLevel,
    dimensions: {
      height: GLASS_HEIGHT,
      outerBaseRadius: OUTER_BASE_RADIUS,
      outerRimRadius: OUTER_RIM_RADIUS,
      innerFloorY: INNER_FLOOR_Y,
      liquidSurfaceY: LIQUID_SURFACE_Y,
      meniscusHeight: MENISCUS_HEIGHT,
    },
  };

  return group;
}

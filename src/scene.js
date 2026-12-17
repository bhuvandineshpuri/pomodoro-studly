import * as THREE from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { createDeskSurface, DESK_PAD_TOP_Y } from "./objects/deskSurface.js";
import { createPomodoroTimer } from "./objects/pomodoroTimer.js";
import { createEspressoGlass } from "./objects/espressoGlass.js";
import { createStudyNotebook } from "./objects/studyNotebook.js";
import { createBrassPen } from "./objects/brassPen.js";

/**
 * Inspects a FloatType equirectangular HDR texture and returns the normalized
 * direction vector of the brightest upper-hemisphere light source (window/sun).
 */
function findHdrPeakDirection(hdrTexture) {
  const { width, height, data } = hdrTexture.image;
  const upperRows = Math.floor(height * 0.49);
  let maxLum = -1;
  let peakU = 0.5;
  let peakV = 0.25;

  // Step by 4 pixels to locate the peak window cell quickly
  for (let y = 0; y < upperRows; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const idx = (y * width + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (lum > maxLum) {
        maxLum = lum;
        peakU = x / width;
        peakV = y / height;
      }
    }
  }

  // Compute luminance-weighted centroid around that brightest window cluster
  let sumX = 0;
  let sumY = 0;
  let sumZ = 0;
  let sumW = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;

  for (let y = 0; y < upperRows; y += 2) {
    const vImg = y / height;
    if (Math.abs(vImg - peakV) > 0.12) continue;
    for (let x = 0; x < width; x += 2) {
      let uImg = x / width;
      let du = uImg - peakU;
      if (du > 0.5) du -= 1.0;
      if (du < -0.5) du += 1.0;
      if (Math.abs(du) > 0.08) continue;

      const idx = (y * width + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (lum < maxLum * 0.35) continue;

      // Matches Three.js equirectUv(dir) with HDRLoader flipY = true:
      // u = atan(dir.z, dir.x) / (2*PI) + 0.5
      // v_gl = 1 - vImg = asin(dir.y) / PI + 0.5
      const phi = (uImg - 0.5) * Math.PI * 2;
      const elev = (0.5 - vImg) * Math.PI;
      const cosE = Math.cos(elev);
      sumX += cosE * Math.cos(phi) * lum;
      sumY += Math.sin(elev) * lum;
      sumZ += cosE * Math.sin(phi) * lum;
      sumW += lum;
      sumR += r * lum;
      sumG += g * lum;
      sumB += b * lum;
    }
  }

  const rawDir = new THREE.Vector3(sumX, sumY, sumZ).normalize();
  const avgColor = new THREE.Color(sumR / sumW, sumG / sumW, sumB / sumW);
  // Normalize peak color to preserve chromatic tint without HDR scale
  const maxC = Math.max(avgColor.r, avgColor.g, avgColor.b, 1e-4);
  avgColor.multiplyScalar(1 / maxC);

  return { rawDir, peakColor: avgColor, maxLum };
}

export async function createHeroScene({
  hdrPath = new URL("../assets/hdr/photo_studio_loft_hall_2k.hdr", import.meta.url).href,
  transparentBackground = false
} = {}) {
  const scene = new THREE.Scene();

  const hdrLoader = new HDRLoader().setDataType(THREE.FloatType);
  const hdr = await hdrLoader.loadAsync(hdrPath);
  hdr.mapping = THREE.EquirectangularReflectionMapping;

  // Locate brightest light source in the real HDRI and orient it to come
  // from the side and slightly behind the hero composition (back-left: ~ -128 deg).
  const { rawDir, peakColor } = findHdrPeakDirection(hdr);
  const rawPhi = Math.atan2(rawDir.z, rawDir.x); // radians
  const targetWorldPhi = THREE.MathUtils.degToRad(-138); // side-left and slightly behind (-X, -Z)

  // Three.js samples envMap using `envMapRotation * worldDir` where R_y(rotY) subtracts rotY from phi.
  // So worldPhi = rawPhi + rotY  =>  rotY = targetWorldPhi - rawPhi.
  const envRotY = targetWorldPhi - rawPhi;

  scene.environment = hdr;
  scene.background = transparentBackground ? null : hdr;
  scene.environmentIntensity = 0.88;
  scene.backgroundBlurriness = 0.09;
  scene.backgroundIntensity = 0.70;
  scene.environmentRotation.set(0, envRotY, 0);
  scene.backgroundRotation.set(0, envRotY, 0);

  // Exact world-space direction of that brightest HDRI window after rotation
  const upAxis = new THREE.Vector3(0, 1, 0);
  const windowLightDir = rawDir.clone().applyAxisAngle(upAxis, -envRotY).normalize();
  // Ensure slight upward daylight angle consistent with the upper window pane (~18 deg)
  if (windowLightDir.y < 0.30) {
    windowLightDir.y = 0.32;
    windowLightDir.normalize();
  }

  // Main key light positioned directly along the brightest HDRI source
  const keyColor = new THREE.Color(0xfff5e6).lerp(peakColor, 0.35);
  const keyLight = new THREE.DirectionalLight(keyColor, 2.60);
  keyLight.position.copy(windowLightDir).multiplyScalar(7.5);
  keyLight.target.position.set(0, 0.15, 0);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.radius = 5.5;
  keyLight.shadow.bias = -0.00018;
  keyLight.shadow.normalBias = 0.012;
  const sc = keyLight.shadow.camera;
  sc.left = -2.6;
  sc.right = 2.6;
  sc.top = 2.1;
  sc.bottom = -2.1;
  sc.near = 2.0;
  sc.far = 15.0;
  sc.updateProjectionMatrix();
  scene.add(keyLight, keyLight.target);

  // Subtle ambient loft bounce so shadows retain natural room tone
  const bounceLight = new THREE.HemisphereLight(0xdfe6ee, 0x3b2a1e, 0.30);
  scene.add(bounceLight);

  // Cozy desk lamp spot light (used in Night lighting mood)
  const deskLampLight = new THREE.SpotLight(0xffb86b, 0, 10, Math.PI / 4, 0.65, 1.8);
  deskLampLight.position.set(-1.35, 2.35, 0.95);
  deskLampLight.target.position.set(0.05, 0.15, 0.05);
  scene.add(deskLampLight, deskLampLight.target);

  // Import each separately-built object without modifying its shape
  const deskSurface = createDeskSurface();
  scene.add(deskSurface);

  const basePomodoroPos = new THREE.Vector3(-0.06, DESK_PAD_TOP_Y, 0.20);
  const basePomodoroRotY = 0.14;
  const pomodoroTimer = createPomodoroTimer();
  pomodoroTimer.position.copy(basePomodoroPos);
  pomodoroTimer.rotation.y = basePomodoroRotY;
  pomodoroTimer.userData.setPomodoroMix?.(0);
  pomodoroTimer.userData.setMinutes?.(25);
  scene.add(pomodoroTimer);

  // Subtle glowing 3D progress halo around the Pomodoro tomato base
  const haloUniforms = {
    uProgress: { value: 0 },
    uColor: { value: new THREE.Color(0xe6392e) },
    uOpacity: { value: 0 }
  };
  const haloMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: haloUniforms,
    vertexShader: `
      varying vec2 vPos;
      void main() {
        vPos = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uProgress;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vPos;
      void main() {
        float ang = atan(vPos.y, vPos.x);
        float norm = fract(0.25 - ang / 6.28318530718);
        float isFilled = step(norm, uProgress);
        float r = length(vPos);
        float soft = smoothstep(0.475, 0.488, r) * (1.0 - smoothstep(0.505, 0.518, r));
        float alpha = soft * uOpacity * (0.18 + 0.82 * isFilled);
        gl_FragColor = vec4(uColor, alpha);
      }
    `
  });
  const haloMesh = new THREE.Mesh(new THREE.RingGeometry(0.475, 0.518, 128), haloMat);
  haloMesh.rotation.x = -Math.PI / 2;
  haloMesh.position.set(basePomodoroPos.x, DESK_PAD_TOP_Y + 0.0006, basePomodoroPos.z);
  scene.add(haloMesh);

  const espressoGlass = createEspressoGlass();
  espressoGlass.position.set(-0.92, DESK_PAD_TOP_Y, -0.24);
  espressoGlass.rotation.y = 0.35;
  scene.add(espressoGlass);

  // Subtle warm espresso steam wisps above the glass
  const steamCount = 22;
  const steamPositions = new Float32Array(steamCount * 3);
  const steamSeeds = new Float32Array(steamCount);
  for (let i = 0; i < steamCount; i++) {
    steamSeeds[i] = Math.random();
    steamPositions[i * 3] = (Math.random() - 0.5) * 0.16;
    steamPositions[i * 3 + 1] = 0.45 + Math.random() * 0.32;
    steamPositions[i * 3 + 2] = (Math.random() - 0.5) * 0.16;
  }
  const steamGeo = new THREE.BufferGeometry();
  steamGeo.setAttribute("position", new THREE.BufferAttribute(steamPositions, 3));
  const steamCanvas = document.createElement("canvas");
  steamCanvas.width = 64; steamCanvas.height = 64;
  const sCtx = steamCanvas.getContext("2d");
  const sGrad = sCtx.createRadialGradient(32, 32, 2, 32, 32, 30);
  sGrad.addColorStop(0, "rgba(255, 248, 240, 0.24)");
  sGrad.addColorStop(1, "rgba(255, 248, 240, 0)");
  sCtx.fillStyle = sGrad;
  sCtx.fillRect(0, 0, 64, 64);
  const steamTex = new THREE.CanvasTexture(steamCanvas);
  steamTex.colorSpace = THREE.SRGBColorSpace;
  const steamMat = new THREE.PointsMaterial({
    map: steamTex,
    size: 0.16,
    transparent: true,
    opacity: 0.26,
    depthWrite: false
  });
  const steamPoints = new THREE.Points(steamGeo, steamMat);
  steamPoints.position.set(espressoGlass.position.x, DESK_PAD_TOP_Y, espressoGlass.position.z);
  scene.add(steamPoints);

  const studyNotebook = createStudyNotebook();
  studyNotebook.position.set(1.04, DESK_PAD_TOP_Y, -0.16);
  studyNotebook.rotation.y = -0.22;
  scene.add(studyNotebook);

  const basePenPos = new THREE.Vector3(0.20, DESK_PAD_TOP_Y, 0.88);
  const basePenRotY = 0.40;
  const brassPen = createBrassPen();
  brassPen.position.copy(basePenPos);
  brassPen.rotation.y = basePenRotY;
  scene.add(brassPen);

  // Hero framing camera (55-65mm editorial lens perspective)
  const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.05, 50);
  camera.position.set(0.32, 1.04, 2.86);
  camera.lookAt(0.02, 0.24, 0.04);

  let ticking = false;
  let alarming = false;
  let alarmElapsed = 0;
  let tickSecondAccum = 0;
  let tickCount = 0;
  let tickImpulse = 0;
  let currentMix = 0;
  let targetMix = 0;
  let displayMinutes = 25;
  let targetMinutes = 25;
  let alarmStartCb = null;
  let alarmStopCb = null;
  let tickCb = null;

  function onAlarmChange({ onStart, onStop, onTick } = {}) {
    alarmStartCb = onStart || null;
    alarmStopCb = onStop || null;
    tickCb = onTick || null;
  }

  function stopAlarm() {
    if (!alarming) return;
    alarming = false;
    alarmElapsed = 0;
    pomodoroTimer.position.copy(basePomodoroPos);
    pomodoroTimer.rotation.set(0, basePomodoroRotY, 0);
    alarmStopCb?.();
  }

  function triggerAlarm() {
    ticking = false;
    alarming = true;
    alarmElapsed = 0;
    alarmStartCb?.();
  }

  function setTicking(enabled) {
    if (alarming) stopAlarm();
    const want = Boolean(enabled) && targetMix > 0.5 && targetMinutes > 0;
    ticking = want;
  }

  function convertToPomodoro(initialMinutes = 25) {
    if (alarming) stopAlarm();
    targetMix = 1;
    targetMinutes = THREE.MathUtils.clamp(initialMinutes, 0, 60);
    sprintTotalMinutes = Math.max(0.05, targetMinutes);
    displayMinutes = targetMinutes;
    pomodoroTimer.userData.setMinutes?.(displayMinutes);
    triggerSquish();
  }

  function resetToTomato() {
    ticking = false;
    if (alarming) stopAlarm();
    targetMix = 0;
  }

  function setPomodoroMixImmediate(t, mins = targetMinutes) {
    ticking = false;
    if (alarming) stopAlarm();
    currentMix = THREE.MathUtils.clamp(t, 0, 1);
    targetMix = currentMix;
    targetMinutes = THREE.MathUtils.clamp(mins, 0, 60);
    displayMinutes = targetMinutes;
    pomodoroTimer.userData.setPomodoroMix?.(currentMix);
    pomodoroTimer.userData.setMinutes?.(displayMinutes);
  }

  function setMinutes(mins) {
    if (alarming) stopAlarm();
    targetMinutes = THREE.MathUtils.clamp(mins, 0, 60);
    sprintTotalMinutes = Math.max(0.05, targetMinutes);
  }

  function adjustMinutes(deltaMinutes) {
    if (targetMix < 0.5) return targetMinutes;
    if (alarming) stopAlarm();
    targetMinutes = THREE.MathUtils.clamp(targetMinutes + deltaMinutes, 0, 60);
    sprintTotalMinutes = Math.max(0.05, targetMinutes);
    return targetMinutes;
  }

  let lightingMood = "morning";
  let glassSipTimer = 0;
  let squishTimer = 0;
  let penCheckTimer = 0;
  let sprintTotalMinutes = 25;
  let activePhase = "focus";

  function triggerGlassSip() {
    glassSipTimer = 1.4;
  }

  function triggerSquish() {
    squishTimer = 0.42;
  }

  function triggerPenCheck() {
    penCheckTimer = 1.1;
  }

  function setCyclePhase(phase) {
    activePhase = phase === "break" ? "break" : "focus";
    haloUniforms.uColor.value.setHex(activePhase === "break" ? 0x4f9c5c : 0xe6392e);
  }

  function setLightingMood(mood) {
    let resolved = mood;
    if (mood === "auto") {
      const hr = new Date().getHours();
      resolved = hr >= 19 || hr < 6 ? "night" : hr >= 16 ? "golden" : "morning";
    }
    lightingMood = resolved;
    if (resolved === "golden") {
      keyLight.color.setHex(0xffb46e);
      keyLight.intensity = 2.95;
      keyLight.position.copy(windowLightDir).setY(0.22).normalize().multiplyScalar(7.5);
      scene.environmentIntensity = 0.68;
      scene.backgroundIntensity = 0.58;
      bounceLight.intensity = 0.24;
      deskLampLight.intensity = 0;
    } else if (resolved === "night") {
      keyLight.color.setHex(0x88a8d8);
      keyLight.intensity = 0.45;
      keyLight.position.copy(windowLightDir).multiplyScalar(7.5);
      scene.environmentIntensity = 0.24;
      scene.backgroundIntensity = 0.18;
      bounceLight.intensity = 0.14;
      deskLampLight.intensity = 18;
    } else {
      keyLight.color.copy(keyColor);
      keyLight.intensity = 2.60;
      keyLight.position.copy(windowLightDir).multiplyScalar(7.5);
      scene.environmentIntensity = 0.88;
      scene.backgroundIntensity = 0.70;
      bounceLight.intensity = 0.30;
      deskLampLight.intensity = 0;
    }
    return lightingMood;
  }

  function getState() {
    return {
      mode: targetMix > 0.5 ? "pomodoro" : "tomato",
      pomodoroMix: currentMix,
      minutes: displayMinutes,
      targetMinutes,
      ticking,
      alarming,
      lightingMood
    };
  }

  function update(deltaSeconds) {
    const dt = Math.min(Math.max(deltaSeconds || 0, 0), 0.1);

    if (Math.abs(targetMix - currentMix) > 0.0005) {
      const alpha = 1 - Math.exp(-8.5 * dt);
      currentMix += (targetMix - currentMix) * alpha;
      if (Math.abs(targetMix - currentMix) <= 0.001) currentMix = targetMix;
      pomodoroTimer.userData.setPomodoroMix?.(currentMix);
    }

    if (ticking && targetMix > 0.5 && dt > 0) {
      tickSecondAccum += dt;
      while (tickSecondAccum >= 1.0 && ticking) {
        tickSecondAccum -= 1.0;
        const prev = targetMinutes;
        targetMinutes -= 1 / 60; // discrete 1-second mechanical escapement step
        tickCount += 1;
        tickImpulse = 1.0;
        tickCb?.(tickCount);
        if (targetMinutes <= 0) {
          targetMinutes = 0;
          displayMinutes = 0;
          pomodoroTimer.userData.setMinutes?.(0);
          if (prev > 0) triggerAlarm();
          else ticking = false;
        }
      }
    } else {
      tickSecondAccum = 0;
    }

    if (Math.abs(targetMinutes - displayMinutes) > 0.0001 || tickImpulse > 0.001) {
      const alphaMin = 1 - Math.exp(-28 * dt);
      displayMinutes += (targetMinutes - displayMinutes) * alphaMin;
      if (Math.abs(targetMinutes - displayMinutes) <= 0.0002) displayMinutes = targetMinutes;
      // Subtle mechanical escapement kick on each 1s tick
      tickImpulse *= Math.exp(-22 * dt);
      const escapementKick = Math.sin(tickImpulse * Math.PI) * 0.015;
      pomodoroTimer.userData.setMinutes?.(displayMinutes + escapementKick);
    }

    if (alarming) {
      alarmElapsed += dt;
      const burstPhase = alarmElapsed % 1.95;
      if (burstPhase < 1.18) {
        const env = Math.sin((burstPhase / 1.18) * Math.PI);
        pomodoroTimer.position.set(
          basePomodoroPos.x + Math.sin(alarmElapsed * 75) * 0.0025 * env,
          basePomodoroPos.y + Math.abs(Math.sin(alarmElapsed * 62)) * 0.0045 * env,
          basePomodoroPos.z + Math.cos(alarmElapsed * 68) * 0.0025 * env
        );
        pomodoroTimer.rotation.set(
          Math.cos(alarmElapsed * 53) * 0.014 * env,
          basePomodoroRotY + Math.sin(alarmElapsed * 44) * 0.016 * env,
          Math.sin(alarmElapsed * 62) * 0.024 * env
        );
      } else {
        pomodoroTimer.position.copy(basePomodoroPos);
        pomodoroTimer.rotation.set(0, basePomodoroRotY, 0);
      }
    }

    // Update 3D progress halo around tomato base
    haloUniforms.uOpacity.value = currentMix * 0.85;
    const elapsedFrac = sprintTotalMinutes > 0 ? 1 - Math.min(1, Math.max(0, displayMinutes / sprintTotalMinutes)) : 0;
    haloUniforms.uProgress.value = ticking || alarming ? elapsedFrac : Math.max(0.04, elapsedFrac);

    // Tactile tomato squish & bounce spring
    if (squishTimer > 0) {
      squishTimer = Math.max(0, squishTimer - dt);
      const p = 1 - squishTimer / 0.42;
      const bounce = Math.sin(p * Math.PI * 2.5) * Math.exp(-4.5 * p) * 0.065;
      const sy = 1 - bounce;
      const sxz = 1 + bounce * 0.5;
      pomodoroTimer.scale.set(sxz, sy, sxz);
    } else {
      pomodoroTimer.scale.set(1, 1, 1);
    }

    // Celebratory brass pen checkmark lift & glide
    if (penCheckTimer > 0) {
      penCheckTimer = Math.max(0, penCheckTimer - dt);
      const p = 1 - penCheckTimer / 1.1;
      const lift = Math.sin(p * Math.PI) * 0.14;
      const sweepX = Math.sin(p * Math.PI * 2) * 0.06;
      const sweepZ = -Math.sin(p * Math.PI) * 0.05;
      brassPen.position.set(basePenPos.x + sweepX, basePenPos.y + lift, basePenPos.z + sweepZ);
      brassPen.rotation.set(0, basePenRotY + Math.sin(p * Math.PI * 2) * 0.25, Math.sin(p * Math.PI) * 0.22);
    } else {
      brassPen.position.copy(basePenPos);
      brassPen.rotation.set(0, basePenRotY, 0);
    }

    // Animate subtle rising espresso steam wisps
    const posAttr = steamGeo.attributes.position;
    for (let i = 0; i < steamCount; i++) {
      let y = posAttr.getY(i) + dt * (0.08 + steamSeeds[i] * 0.05);
      if (y > 0.82) y = 0.45;
      posAttr.setY(i, y);
      posAttr.setX(i, Math.sin(y * 9 + steamSeeds[i] * 6.28) * 0.045);
    }
    posAttr.needsUpdate = true;

    // Gentle sip-tilt animation on espresso glass while keeping liquid level
    if (glassSipTimer > 0) {
      glassSipTimer = Math.max(0, glassSipTimer - dt);
      const tilt = Math.sin((1 - glassSipTimer / 1.4) * Math.PI) * 0.24;
      espressoGlass.rotation.z = -tilt;
      espressoGlass.position.y = DESK_PAD_TOP_Y + Math.sin((1 - glassSipTimer / 1.4) * Math.PI) * 0.09;
    } else {
      espressoGlass.rotation.z = 0;
      espressoGlass.position.y = DESK_PAD_TOP_Y;
    }

    espressoGlass.updateMatrixWorld();
    const worldQuat = new THREE.Quaternion();
    espressoGlass.getWorldQuaternion(worldQuat);
    espressoGlass.userData.keepLiquidLevel?.(worldQuat);
  }

  function dispose() {
    stopAlarm();
    scene.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          for (const v of Object.values(m)) {
            if (v && v.isTexture) v.dispose();
          }
          m.dispose();
        }
      }
      obj.dispose?.();
    });
    hdr.dispose();
  }

  return {
    scene,
    camera,
    objects: { deskSurface, pomodoroTimer, espressoGlass, studyNotebook, brassPen },
    lightInfo: {
      rawDir: rawDir.toArray(),
      windowLightDir: windowLightDir.toArray(),
      envRotDeg: THREE.MathUtils.radToDeg(envRotY)
    },
    convertToPomodoro,
    resetToTomato,
    setPomodoroMixImmediate,
    setTicking,
    setMinutes,
    adjustMinutes,
    stopAlarm,
    triggerAlarm,
    onAlarmChange,
    setLightingMood,
    triggerGlassSip,
    triggerSquish,
    triggerPenCheck,
    setCyclePhase,
    getState,
    update,
    dispose
  };
}

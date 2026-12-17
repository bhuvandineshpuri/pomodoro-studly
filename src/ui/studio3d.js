import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { createPomodoroTimer } from "../objects/pomodoroTimer.js";
import { createStudyNotebook } from "../objects/studyNotebook.js";
import { createBrassPen } from "../objects/brassPen.js";
import { createEspressoGlass } from "../objects/espressoGlass.js";
import { initWakeLock } from "./wakeLock.js";

/**
 * Interactive 3D backdrop for Studly's separate studio interfaces.
 * Supports pointer-parallax, drag-to-orbit, real HDRI PBR lighting, and Screen Wake Lock.
 */
export async function createStudio3D(canvas, { focus = "pomodoro" } = {}) {
  initWakeLock();
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: "high-performance"
  });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();

  const hdr = await new HDRLoader()
    .setDataType(THREE.FloatType)
    .loadAsync(new URL("../../assets/hdr/photo_studio_loft_hall_2k.hdr", import.meta.url).href);
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  scene.environment = hdr;
  scene.environmentIntensity = 0.95;

  const keyLight = new THREE.DirectionalLight(0xfff4e4, 2.4);
  keyLight.position.set(-3.0, 2.6, -2.2);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xffd6c2, 0.9);
  rimLight.position.set(2.5, 1.8, 2.5);
  scene.add(rimLight);

  const camera = new THREE.PerspectiveCamera(32, window.innerWidth / window.innerHeight, 0.05, 40);
  camera.position.set(0.35, 0.65, 2.15);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.enableZoom = false;
  controls.enablePan = false;
  controls.target.set(0, 0.18, 0);
  controls.update();

  const stageGroup = new THREE.Group();
  scene.add(stageGroup);

  let heroObj = null;
  if (focus === "pomodoro") {
    const t = createPomodoroTimer();
    t.userData.setPomodoroMix?.(1);
    t.userData.setMinutes?.(25);
    t.position.set(0.45, -0.18, 0);
    heroObj = t;
  } else if (focus === "notebook") {
    const nb = createStudyNotebook();
    nb.position.set(0.38, -0.08, 0);
    nb.rotation.set(0.28, -0.45, -0.08);
    heroObj = nb;
  } else if (focus === "pen") {
    const pen = createBrassPen();
    pen.scale.setScalar(1.35);
    pen.position.set(0.32, 0.05, 0);
    pen.rotation.set(0.25, -0.42, 0.18);
    heroObj = pen;
  } else if (focus === "glass") {
    const glass = createEspressoGlass();
    glass.scale.setScalar(1.35);
    glass.position.set(0.42, -0.24, 0);
    heroObj = glass;
  } else {
    // Hub: floating trio arrangement
    const t = createPomodoroTimer();
    t.userData.setPomodoroMix?.(1);
    t.userData.setMinutes?.(25);
    t.position.set(0.42, -0.16, 0.1);

    const pen = createBrassPen();
    pen.position.set(0.55, -0.22, 0.72);
    pen.rotation.set(0, 0.35, 0);

    const glass = createEspressoGlass();
    glass.position.set(-0.28, -0.18, -0.35);

    stageGroup.add(t, pen, glass);
    heroObj = stageGroup;
  }

  if (heroObj && heroObj !== stageGroup) {
    stageGroup.add(heroObj);
  }

  let pointerX = 0;
  let pointerY = 0;
  window.addEventListener("pointermove", (e) => {
    pointerX = (e.clientX / window.innerWidth) * 2 - 1;
    pointerY = (e.clientY / window.innerHeight) * 2 - 1;
  });

  const resize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  window.addEventListener("resize", resize);

  const timer = new THREE.Timer();
  timer.connect(document);

  renderer.setAnimationLoop(() => {
    timer.update();
    const t = timer.getElapsed();
    stageGroup.rotation.y = THREE.MathUtils.lerp(stageGroup.rotation.y, pointerX * 0.18 + Math.sin(t * 0.35) * 0.08, 0.04);
    stageGroup.rotation.x = THREE.MathUtils.lerp(stageGroup.rotation.x, pointerY * 0.08, 0.04);
    stageGroup.position.y = Math.sin(t * 0.9) * 0.025;
    controls.update();
    renderer.render(scene, camera);
  });

  return { scene, camera, controls, stageGroup };
}

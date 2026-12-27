import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { SegmentKey } from '../../../healthTypes';
import { REGIONS, REGION_INDEX, RegionKey, classifyVertex, SEGMENT_ANCHORS } from './bodyModel';

// Holographic body: a depth pre-pass hides the far side, then a glowing translucent layer is drawn on top.
// Colours come in per region; a scan line sweeps down when the data changes.

const MODEL_URL = `${import.meta.env.BASE_URL}models/body_male.glb`;
const N = REGIONS.length;

const vertexShader = /* glsl */ `
  attribute float region;
  varying float vRegion;
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec3 vPos;
  void main() {
    vRegion = region;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vPos = position;
    vNormal = normalize(mat3(modelMatrix) * normal);
    vView = normalize(cameraPosition - world.xyz);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColors[${N}];
  uniform float uGlow[${N}];
  uniform float uScan;      // height of the scan line, sweeping top to bottom
  uniform float uTime;
  uniform float uSelected;  // region index, -1 for none
  varying float vRegion;
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec3 vPos;
  void main() {
    int idx = int(vRegion + 0.5);
    vec3 col = uColors[0];
    float glow = uGlow[0];
    for (int i = 0; i < ${N}; i++) { if (i == idx) { col = uColors[i]; glow = uGlow[i]; } }
    float fres = pow(1.0 - clamp(dot(normalize(vNormal), normalize(vView)), 0.0, 1.0), 2.2);
    float rings = smoothstep(0.92, 1.0, fract(vPos.y * 55.0)) * 0.22;
    float revealed = step(uScan, vPos.y);
    float band = smoothstep(0.035, 0.0, abs(vPos.y - uScan)) * step(0.0, uScan);
    float sel = abs(float(idx) - uSelected) < 0.5 ? 0.12 + 0.08 * sin(uTime * 4.0) : 0.0;
    float dim = uSelected >= 0.0 && sel == 0.0 ? 0.55 : 1.0;
    vec3 base = col * (0.16 + 0.55 * glow) + col * fres * (0.8 + glow) + col * rings * (0.5 + glow);
    base += vec3(0.6, 0.95, 1.0) * band * 1.6 + col * sel;
    float alpha = (0.28 + 0.62 * fres + rings + sel) * mix(0.12, 1.0, revealed) + band;
    gl_FragColor = vec4(base * dim * mix(0.25, 1.0, revealed), clamp(alpha, 0.0, 1.0));
  }
`;

export interface Body3DViewerProps {
  colors: { rgb: [number, number, number]; glow: number }[];
  scanKey: string;                                   // changes → replay the scan sweep
  selected: RegionKey | null;
  onSelect: (region: RegionKey | null) => void;
  labelRefs: React.MutableRefObject<Partial<Record<SegmentKey, HTMLDivElement | null>>>;
  onReady?: () => void;
}

const Body3DViewer: React.FC<Body3DViewerProps> = ({ colors, scanKey, selected, onSelect, labelRefs, onReady }) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const uniformsRef = useRef<{ [k: string]: THREE.IUniform } | null>(null);
  const scanStartRef = useRef(0);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let disposed = false;
    const width = () => mount.clientWidth;
    const height = () => mount.clientHeight;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width(), height());
    renderer.setClearColor(0x000000, 0);
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, width() / height(), 0.05, 50);

    // Fit the whole body into the upper part of the screen (the controls cover the bottom on phones)
    const fit = () => {
      const w = width(), h = height();
      const portrait = h > w;
      const share = portrait ? 0.56 : 0.72;            // fraction of the height the body may use
      const centre = portrait ? 0.37 : 0.42;           // where its middle sits, from the top
      const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const byHeight = 1.95 / share / (2 * tanV);
      const byWidth = 1.15 / (2 * tanV * (w / h));
      const dist = Math.max(byHeight, byWidth);
      camera.aspect = w / h;
      camera.position.setLength(1).multiplyScalar(dist).add(new THREE.Vector3(0, 0.86, 0)).setY(0.86 + dist * 0.06);
      camera.setViewOffset(w, h, 0, (0.5 - centre) * h, w, h);
      camera.updateProjectionMatrix();
      return dist;
    };
    camera.position.set(0, 0, 1);
    const fitDist = fit();

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.86, 0);
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.minDistance = fitDist * 0.45;
    controls.maxDistance = fitDist * 1.3;
    controls.minPolarAngle = Math.PI * 0.2;
    controls.maxPolarAngle = Math.PI * 0.62;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.9;
    controls.addEventListener('start', () => { controls.autoRotate = false; });

    // Platform: concentric glowing rings with a slow spinning tick ring
    const floorMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform float uTime; varying vec2 vUv;
        void main(){ vec2 p = vUv*2.0-1.0; float r = length(p); float a = atan(p.y,p.x);
          float rings = smoothstep(0.015,0.0,abs(fract(r*6.0)-0.5)-0.47);
          float rim = smoothstep(0.02,0.0,abs(r-0.92));
          float ticks = step(0.86,r)*step(r,0.9)*step(0.5,fract(a*24.0/6.2831+uTime*0.05));
          float fade = smoothstep(1.0,0.2,r);
          float a2 = (rings*0.25 + rim*0.8 + ticks*0.5) * fade + smoothstep(0.6,0.0,r)*0.12;
          gl_FragColor = vec4(vec3(0.13,0.83,0.93)*a2, a2); }`,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.6), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.005;
    scene.add(floor);

    // Floating particles
    const pCount = 220;
    const pPos = new Float32Array(pCount * 3);
    for (let i = 0; i < pCount; i++) {
      const r = 0.35 + Math.random() * 0.6, a = Math.random() * Math.PI * 2;
      pPos[i * 3] = Math.cos(a) * r; pPos[i * 3 + 1] = Math.random() * 1.9; pPos[i * 3 + 2] = Math.sin(a) * r;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    const particles = new THREE.Points(pGeo, new THREE.PointsMaterial({ color: 0x67e8f9, size: 0.008, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
    scene.add(particles);

    const uniforms: { [k: string]: THREE.IUniform } = {
      uColors: { value: Array.from({ length: N }, () => new THREE.Color(0x22d3ee)) },
      uGlow: { value: new Array(N).fill(0.4) },
      uScan: { value: 2 },
      uTime: { value: 0 },
      uSelected: { value: -1 },
    };
    uniformsRef.current = uniforms;
    const holo = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    // Pushed back slightly so the glowing pass never z-fights with it
    const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });

    let body: THREE.Mesh | null = null;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    loader.load(MODEL_URL, gltf => {
      if (disposed) return;
      let src: THREE.Mesh | null = null;
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse(o => { if (!src && (o as THREE.Mesh).isMesh) src = o as THREE.Mesh; });
      if (!src) return;
      // The file stores quantised positions plus a node transform: bake it into plain float metres
      const m = src as THREE.Mesh;
      const qp = m.geometry.getAttribute('position'), qn = m.geometry.getAttribute('normal');
      const fp = new Float32Array(qp.count * 3), fn = new Float32Array(qp.count * 3);
      for (let i = 0; i < qp.count; i++) {
        fp[i * 3] = qp.getX(i); fp[i * 3 + 1] = qp.getY(i); fp[i * 3 + 2] = qp.getZ(i);
        fn[i * 3] = qn.getX(i); fn[i * 3 + 1] = qn.getY(i); fn[i * 3 + 2] = qn.getZ(i);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(fp, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(fn, 3));
      if (m.geometry.index) g.setIndex(m.geometry.index);
      g.applyMatrix4(m.matrixWorld);
      const pos = g.getAttribute('position');
      const region = new Float32Array(pos.count);
      for (let i = 0; i < pos.count; i++) region[i] = REGION_INDEX[classifyVertex(pos.getX(i), pos.getY(i), pos.getZ(i))];
      g.setAttribute('region', new THREE.BufferAttribute(region, 1));
      const pre = new THREE.Mesh(g, depthOnly);
      pre.renderOrder = 0;
      body = new THREE.Mesh(g, holo);
      body.renderOrder = 1;
      scene.add(pre, body);
      scanStartRef.current = performance.now();
      onReady?.();
    });

    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(width(), height()), 0.75, 0.55, 0.12);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downAt = { x: 0, y: 0 };
    const onDown = (e: PointerEvent) => { downAt = { x: e.clientX, y: e.clientY }; };
    const onUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 6 || !body) return; // a drag, not a tap
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObject(body, false)[0];
      const regionAttr = body.geometry.getAttribute('region');
      onSelectRef.current(hit?.face ? REGIONS[Math.round(regionAttr.getX(hit.face.a))].key : null);
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);

    const onResize = () => {
      fit();
      renderer.setSize(width(), height());
      composer.setSize(width(), height());
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(mount);

    const v = new THREE.Vector3();
    const clock = new THREE.Clock();
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const t = clock.getElapsedTime();
      uniforms.uTime.value = t;
      floorMat.uniforms.uTime.value = t;
      particles.rotation.y = t * 0.04;
      // Scan sweep: 1.8 s from the top of the head to the floor
      const k = (performance.now() - scanStartRef.current) / 1800;
      uniforms.uScan.value = k >= 1 ? -1 : 1.75 - k * 1.8;
      controls.update();
      composer.render();
      // HUD labels sit in a column at the screen edge, with a leader line to their anchor point
      const rect = mount.getBoundingClientRect();
      for (const key of Object.keys(SEGMENT_ANCHORS) as SegmentKey[]) {
        const el = labelRefs.current[key];
        if (!el) continue;
        v.set(...SEGMENT_ANCHORS[key]).project(camera);
        const ax = (v.x * 0.5 + 0.5) * rect.width;
        const ay = (-v.y * 0.5 + 0.5) * rect.height;
        const left = key === 'torso' || ax < rect.width / 2;
        const card = el.firstElementChild as HTMLElement | null;
        const line = el.lastElementChild as HTMLElement | null;
        const cw = card?.offsetWidth ?? 90;
        const margin = Math.max(10, rect.width / 2 - 260);
        const cx = left ? margin : rect.width - margin - cw;
        el.style.transform = `translate(${cx}px, ${ay}px)`;
        if (card) card.style.transform = 'translateY(-50%)';
        if (line) {
          const from = left ? cw : 0;
          const to = ax - cx;
          line.style.left = `${Math.min(from, to)}px`;
          line.style.width = `${Math.max(0, Math.abs(to - from))}px`;
        }
        el.style.opacity = k < 1 ? '0' : '1';
      }
    };
    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointerup', onUp);
      controls.dispose();
      composer.dispose();
      scene.traverse(o => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose?.();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach(x => x.dispose()); else mat?.dispose?.();
      });
      renderer.dispose();
      mount.removeChild(renderer.domElement);
    };
  }, [labelRefs, onReady]);

  // Recolour and replay the scan when the data or mode changes
  useEffect(() => {
    const u = uniformsRef.current;
    if (!u) return;
    colors.forEach((c, i) => { (u.uColors.value as THREE.Color[])[i].setRGB(...c.rgb); (u.uGlow.value as number[])[i] = c.glow; });
  }, [colors]);
  useEffect(() => { scanStartRef.current = performance.now(); }, [scanKey]);
  useEffect(() => {
    if (uniformsRef.current) uniformsRef.current.uSelected.value = selected ? REGION_INDEX[selected] : -1;
  }, [selected]);

  return <div ref={mountRef} className="absolute inset-0 touch-none" />;
};

export default Body3DViewer;

"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";

export type ParticleSceneIndex = 0 | 1 | 2 | 3;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

interface MorphData {
  sphere: Float32Array;
  sphereMeta: Float32Array; // [radius, phi, y] for gentle internal spherical swirl
  dna: Float32Array;
  dnaMeta: Float32Array; // [localX, localY, localZ] before 30deg tilt so helix spins around its own tilted axis
  flask: Float32Array;
  atom: Float32Array;
  dispersal: Float32Array;
  atomOrbitMeta: Float32Array; // [ringIdx (-1=nucleus,0..2), rx, ry, baseAngle]
  darkColors: Float32Array;
  lightColors: Float32Array;
}

// Per-ring config: [tiltX, baseRotZ, revSpeed, ringSpinSpeed, planeYawSpeed]
const ATOM_RINGS: ReadonlyArray<[number, number, number, number, number]> = [
  [0.52, 0.35, 0.85, 0.24, 0.14],   // Ring 0 (~30 deg)
  [-0.64, -0.58, -0.68, -0.20, 0.18], // Ring 1 (~-37 deg)
  [1.44, 0.85, 1.02, 0.16, -0.15],  // Ring 2 (~82 deg)
];

/**
 * Generates deterministic correlated point clouds across 4 scientific forms:
 * 0: Fibonacci Sphere (outer shell), 1: ~30deg Tilted DNA Double Helix,
 * 2: Laboratory Glassware (flasks + meniscus), 3: Atom (nucleus + 3 inclined orbital rings).
 */
function buildMorphTargets(count: number): MorphData {
  const sphere = new Float32Array(count * 3);
  const sphereMeta = new Float32Array(count * 3);
  const dna = new Float32Array(count * 3);
  const dnaMeta = new Float32Array(count * 3);
  const flask = new Float32Array(count * 3);
  const atom = new Float32Array(count * 3);
  const dispersal = new Float32Array(count * 3);
  const atomOrbitMeta = new Float32Array(count * 4);
  const darkColors = new Float32Array(count * 3);
  const lightColors = new Float32Array(count * 3);

  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const darkPrimary = new THREE.Color("#28C76F");
  const darkHighlight = new THREE.Color("#E8FFF2");
  const lightPrimary = new THREE.Color("#168A4A");
  const lightHighlight = new THREE.Color("#0F5E33");

  // ~30 degree inclination from the vertical axis
  const dnaTilt = (30 * Math.PI) / 180;
  const cosDna = Math.cos(dnaTilt);
  const sinDna = Math.sin(dnaTilt);

  for (let i = 0; i < count; i += 1) {
    const idx3 = i * 3;
    const idx4 = i * 4;
    const tNorm = i / Math.max(1, count - 1);

    const seedA = Math.sin(i * 12.9898 + 1.23) * 43758.5453;
    const randA = seedA - Math.floor(seedA);
    const seedB = Math.sin(i * 78.233 + 4.56) * 19341.123;
    const randB = seedB - Math.floor(seedB);

    // Deterministic radial/spiral dispersal direction used during smooth breakup/reformation
    const dispPhi = randA * Math.PI * 2;
    const dispZ = randB * 2 - 1;
    const dispR = 0.72 + (i % 7) * 0.14;
    const dispFlat = Math.sqrt(Math.max(0, 1 - dispZ * dispZ));
    dispersal[idx3] = Math.cos(dispPhi) * dispFlat * dispR;
    dispersal[idx3 + 1] = dispZ * dispR;
    dispersal[idx3 + 2] = Math.sin(dispPhi) * dispFlat * dispR;

    // 0: Fibonacci spherical shell + stored spherical parameters for internal drift
    const y = 1 - tNorm * 2;
    const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i;
    const rShell = 1.65 + (randA - 0.5) * 0.08;
    sphere[idx3] = Math.cos(theta) * radiusAtY * rShell;
    sphere[idx3 + 1] = y * rShell;
    sphere[idx3 + 2] = Math.sin(theta) * radiusAtY * rShell;
    sphereMeta[idx3] = rShell;
    sphereMeta[idx3 + 1] = theta;
    sphereMeta[idx3 + 2] = y;

    // 1: DNA double helix + base-pair rungs tilted ~30 deg from vertical
    const rungBucket = i % 11;
    const helixY = (tNorm - 0.5) * 3.85;
    const helixAngle = tNorm * Math.PI * 6.5;
    let rawDnaX = 0;
    let rawDnaY = helixY;
    let rawDnaZ = 0;
    if (rungBucket === 0 || rungBucket === 5) {
      const bridge = randB * 2 - 1;
      rawDnaX = Math.cos(helixAngle) * 0.88 * bridge;
      rawDnaY = helixY + (randA - 0.5) * 0.04;
      rawDnaZ = Math.sin(helixAngle) * 0.88 * bridge;
    } else {
      const strandSign = i % 2 === 0 ? 1 : -1;
      const spread = (randA - 0.5) * 0.14;
      rawDnaX = Math.cos(helixAngle + (strandSign < 0 ? Math.PI : 0)) * (0.9 + spread);
      rawDnaY = helixY + (randB - 0.5) * 0.05;
      rawDnaZ = Math.sin(helixAngle + (strandSign < 0 ? Math.PI : 0)) * (0.9 + spread);
    }
    dnaMeta[idx3] = rawDnaX;
    dnaMeta[idx3 + 1] = rawDnaY;
    dnaMeta[idx3 + 2] = rawDnaZ;
    dna[idx3] = rawDnaX * cosDna - rawDnaY * sinDna;
    dna[idx3 + 1] = rawDnaX * sinDna + rawDnaY * cosDna;
    dna[idx3 + 2] = rawDnaZ;

    // 2: Laboratory glassware (Erlenmeyer flask left + Volumetric flask right)
    if (i % 5 !== 0) {
      const h = tNorm;
      let rFlask = 0.28;
      if (h < 0.65) {
        rFlask = 1.15 - (h / 0.65) * 0.87;
      } else {
        rFlask = 0.28 + (h > 0.94 ? 0.08 : 0);
      }
      const angle = randA * Math.PI * 2;
      const isLiquid = h < 0.36 && randB > 0.68;
      const rActual = isLiquid ? rFlask * Math.sqrt(randB) : rFlask;
      flask[idx3] = Math.cos(angle) * rActual - 0.48;
      flask[idx3 + 1] = (h - 0.5) * 3.1;
      flask[idx3 + 2] = Math.sin(angle) * rActual;
    } else {
      const h = randB;
      const rSec = h < 0.48 ? 0.62 * Math.sin((h / 0.48) * Math.PI * 0.85) + 0.18 : 0.16;
      const angle = randA * Math.PI * 2;
      flask[idx3] = Math.cos(angle) * rSec + 0.88;
      flask[idx3 + 1] = (h - 0.48) * 2.9;
      flask[idx3 + 2] = Math.sin(angle) * rSec;
    }

    // 3: Atom (central nucleus + 3 distinct inclined elliptical rings)
    if (i < count * 0.15) {
      const phi = randA * Math.PI * 2;
      const cosTheta = randB * 2 - 1;
      const sinTheta = Math.sqrt(Math.max(0, 1 - cosTheta * cosTheta));
      const rn = 0.32 * Math.cbrt(((i * 7) % 100) / 100 + 0.12);
      atom[idx3] = Math.cos(phi) * sinTheta * rn;
      atom[idx3 + 1] = cosTheta * rn;
      atom[idx3 + 2] = Math.sin(phi) * sinTheta * rn;
      atomOrbitMeta[idx4] = -1;
      atomOrbitMeta[idx4 + 1] = rn;
      atomOrbitMeta[idx4 + 2] = 0;
      atomOrbitMeta[idx4 + 3] = phi;
    } else {
      const orbitIdx = i % 3;
      const angle = tNorm * Math.PI * 24 + randA * 0.25;
      const rx = 2.04 + (randB - 0.5) * 0.05;
      const ry = 0.72 + (randA - 0.5) * 0.05;
      const [tiltX, baseRotZ] = ATOM_RINGS[orbitIdx]!;
      const px = Math.cos(angle) * rx;
      const py = Math.sin(angle) * ry;
      const x1 = px * Math.cos(baseRotZ) - py * Math.sin(baseRotZ);
      const y1 = px * Math.sin(baseRotZ) + py * Math.cos(baseRotZ);
      atom[idx3] = x1;
      atom[idx3 + 1] = y1 * Math.cos(tiltX);
      atom[idx3 + 2] = y1 * Math.sin(tiltX);

      atomOrbitMeta[idx4] = orbitIdx;
      atomOrbitMeta[idx4 + 1] = rx;
      atomOrbitMeta[idx4 + 2] = ry;
      atomOrbitMeta[idx4 + 3] = angle;
    }

    const mix = randA > 0.86 ? randB * 0.55 : 0;
    const dc = darkPrimary.clone().lerp(darkHighlight, mix);
    darkColors[idx3] = dc.r;
    darkColors[idx3 + 1] = dc.g;
    darkColors[idx3 + 2] = dc.b;

    const lc = lightPrimary.clone().lerp(lightHighlight, mix * 0.85);
    lightColors[idx3] = lc.r;
    lightColors[idx3 + 1] = lc.g;
    lightColors[idx3 + 2] = lc.b;
  }

  return {
    sphere,
    sphereMeta,
    dna,
    dnaMeta,
    flask,
    atom,
    dispersal,
    atomOrbitMeta,
    darkColors,
    lightColors,
  };
}

function StaticParticleSvgFallback({ activeScene }: { activeScene: ParticleSceneIndex }) {
  const labels = ["Spherical Workspace", "DNA Helix", "Laboratory Glassware", "Atomic Orbitals"];
  return (
    <div
      data-testid="particle-static-fallback"
      aria-label={`Static scientific visualization: ${labels[activeScene]}`}
      className="flex h-full w-full items-center justify-center p-8"
    >
      <svg viewBox="0 0 360 360" className="h-full max-h-[380px] w-full max-w-[380px] opacity-85">
        {activeScene === 0 && (
          <g fill="none" stroke="#28C76F" strokeWidth="1.2" strokeDasharray="2 7">
            <circle cx="180" cy="180" r="126" strokeOpacity="0.9" />
            <ellipse cx="180" cy="180" rx="126" ry="52" strokeOpacity="0.65" />
            <ellipse cx="180" cy="180" rx="52" ry="126" strokeOpacity="0.65" />
            <circle cx="180" cy="180" r="88" strokeOpacity="0.45" />
          </g>
        )}
        {activeScene === 1 && (
          <g
            fill="none"
            stroke="#28C76F"
            strokeWidth="1.6"
            strokeDasharray="3 6"
            transform="rotate(-30 180 180)"
          >
            <path d="M125 45 C235 95, 235 155, 125 205 C125 255, 235 285, 235 320" />
            <path d="M235 45 C125 95, 125 155, 235 205 C235 255, 125 285, 125 320" strokeOpacity="0.7" />
            <line x1="145" y1="88" x2="215" y2="88" strokeOpacity="0.55" />
            <line x1="145" y1="158" x2="215" y2="158" strokeOpacity="0.55" />
            <line x1="145" y1="228" x2="215" y2="228" strokeOpacity="0.55" />
            <line x1="145" y1="286" x2="215" y2="286" strokeOpacity="0.55" />
          </g>
        )}
        {activeScene === 2 && (
          <g fill="none" stroke="#28C76F" strokeWidth="1.6" strokeDasharray="2 6">
            <path d="M150 55 L150 115 L85 265 L235 265 L170 115 L170 55 Z" />
            <line x1="105" y1="215" x2="215" y2="215" strokeOpacity="0.65" />
            <rect x="242" y="130" width="52" height="135" rx="6" strokeOpacity="0.6" />
          </g>
        )}
        {activeScene === 3 && (
          <g fill="none" stroke="#28C76F" strokeWidth="1.4" strokeDasharray="2 6">
            <circle cx="180" cy="180" r="14" fill="#28C76F" fillOpacity="0.75" />
            <ellipse cx="180" cy="180" rx="132" ry="48" transform="rotate(-30 180 180)" />
            <ellipse cx="180" cy="180" rx="132" ry="48" transform="rotate(35 180 180)" />
            <ellipse cx="180" cy="180" rx="132" ry="48" transform="rotate(84 180 180)" strokeOpacity="0.7" />
          </g>
        )}
      </svg>
    </div>
  );
}

export function ParticleMorphStage({
  scrollProgress,
  activeScene,
  reducedMotion,
}: {
  scrollProgress: number;
  activeScene: ParticleSceneIndex;
  reducedMotion: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const progressRef = useRef(scrollProgress);
  progressRef.current = scrollProgress;
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    if (reducedMotion || typeof window === "undefined") return;
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const isMobile = window.innerWidth < 768;
    const count = isMobile ? 1100 : 2800;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.65);

    renderer.setPixelRatio(dpr);
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      42,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      100,
    );
    camera.position.z = isMobile ? 6.5 : 5.25;

    const targets = buildMorphTargets(count);
    const positions = new Float32Array(targets.sphere);
    const isLightInitially = !document.documentElement.classList.contains("dark");
    const colorCopy = new Float32Array(isLightInitially ? targets.lightColors : targets.darkColors);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const colorAttr = new THREE.BufferAttribute(colorCopy, 3);
    geometry.setAttribute("color", colorAttr);

    const material = new THREE.PointsMaterial({
      size: isMobile ? 0.042 : 0.036,
      vertexColors: true,
      transparent: true,
      opacity: isLightInitially ? 0.78 : 0.92,
      sizeAttenuation: true,
      depthWrite: false,
    });

    const points = new THREE.Points(geometry, material);
    scene.add(points);

    const themeObserver = new MutationObserver(() => {
      const isLight = !document.documentElement.classList.contains("dark");
      const src = isLight ? targets.lightColors : targets.darkColors;
      (colorAttr.array as Float32Array).set(src);
      colorAttr.needsUpdate = true;
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    let rafId = 0;
    let smoothedProgress = progressRef.current;
    let elapsed = 0;
    let lastNow = performance.now();

    const dnaTilt = (30 * Math.PI) / 180;
    const cosDna = Math.cos(dnaTilt);
    const sinDna = Math.sin(dnaTilt);

    const animate = (now: number) => {
      rafId = window.requestAnimationFrame(animate);
      if (document.hidden) {
        lastNow = now;
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;
      elapsed += dt;
      const t = elapsed;

      // Smooth damped progress chase (~1.5-2.0s progressive transition, symmetric forward/reverse)
      const chaseAlpha = 1 - Math.exp(-dt * 1.9);
      smoothedProgress += (progressRef.current - smoothedProgress) * chaseAlpha;
      const p = smoothedProgress;

      // Extended continuous scroll transitions:
      // 0: Sphere [0.00..0.05] -> [0.05..0.31] DNA -> [0.34..0.60] Flask -> [0.63..0.89] Atom
      let fromKey: "sphere" | "dna" | "flask" | "atom" = "sphere";
      let toKey: "sphere" | "dna" | "flask" | "atom" = "sphere";
      let localMix = 0;

      if (p < 0.325) {
        fromKey = "sphere";
        toKey = "dna";
        localMix = smoothstep(0.05, 0.31, p);
      } else if (p < 0.615) {
        fromKey = "dna";
        toKey = "flask";
        localMix = smoothstep(0.34, 0.60, p);
      } else if (p < 0.90) {
        fromKey = "flask";
        toKey = "atom";
        localMix = smoothstep(0.63, 0.89, p);
      } else {
        fromKey = "atom";
        toKey = "atom";
        localMix = 1;
      }

      const useDynamicSphere = fromKey === "sphere";
      const useDynamicDna = fromKey === "dna" || toKey === "dna";
      const useDynamicAtom = fromKey === "atom" || toKey === "atom";

      // Controlled dispersal wave peaking mid-transition so particles visibly separate, travel, and reform
      const transitionWave = Math.pow(Math.sin(localMix * Math.PI), 0.88);
      const scatterStrength = transitionWave * (isMobile ? 0.52 : 0.78);
      const swirlAngle = transitionWave * 0.55;
      const cosSwirl = Math.cos(swirlAngle);
      const sinSwirl = Math.sin(swirlAngle);

      // Moderate speed increase + ~1.3x individual multi-frequency oscillation
      const driftTime = t * 1.15;
      const vibAmp = isMobile ? 0.020 : 0.033;
      const fineVibAmp = vibAmp * 0.48;
      const tertiaryAmp = vibAmp * 0.28;

      const sphereRot = driftTime * 0.18;
      const helixSpin = driftTime * 0.34;
      const cosHelix = Math.cos(helixSpin);
      const sinHelix = Math.sin(helixSpin);

      const posAttr = geometry.getAttribute("position") as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const { sphereMeta, dnaMeta, flask, atomOrbitMeta, dispersal } = targets;

      for (let i = 0; i < count; i += 1) {
        const k = i * 3;
        const m4 = i * 4;

        let fx = flask[k]!;
        let fy = flask[k + 1]!;
        let fz = flask[k + 2]!;
        let tx = flask[k]!;
        let ty = flask[k + 1]!;
        let tz = flask[k + 2]!;

        if (useDynamicSphere) {
          const rShell = sphereMeta[k]!;
          const baseTheta = sphereMeta[k + 1]! + sphereRot * (0.75 + 0.5 * ((i % 5) / 4));
          const sy = sphereMeta[k + 2]!;
          const radY = Math.sqrt(Math.max(0, 1 - sy * sy));
          const breathe = 1 + Math.sin(driftTime * 0.9 + i * 0.05) * 0.018;
          fx = Math.cos(baseTheta) * radY * rShell * breathe;
          fy = sy * rShell * breathe;
          fz = Math.sin(baseTheta) * radY * rShell * breathe;
        }

        if (useDynamicDna) {
          const lx = dnaMeta[k]!;
          const ly = dnaMeta[k + 1]!;
          const lz = dnaMeta[k + 2]!;
          // Spin helix smoothly around its local axis, then incline by 30 deg from vertical
          const spunX = lx * cosHelix - lz * sinHelix;
          const spunZ = lx * sinHelix + lz * cosHelix;
          const dx = spunX * cosDna - ly * sinDna;
          const dy = spunX * sinDna + ly * cosDna;
          const dz = spunZ;
          if (fromKey === "dna") {
            fx = dx;
            fy = dy;
            fz = dz;
          }
          if (toKey === "dna") {
            tx = dx;
            ty = dy;
            tz = dz;
          }
        }

        if (useDynamicAtom) {
          const ringIdx = atomOrbitMeta[m4]!;
          let ax: number;
          let ay: number;
          let az: number;

          if (ringIdx < 0) {
            const nPulse = 1 + Math.sin(driftTime * 1.5 + i * 0.12) * 0.045;
            ax = targets.atom[k]! * nPulse;
            ay = targets.atom[k + 1]! * nPulse;
            az = targets.atom[k + 2]! * nPulse;
          } else {
            const rx = atomOrbitMeta[m4 + 1]!;
            const ry = atomOrbitMeta[m4 + 2]!;
            const baseAngle = atomOrbitMeta[m4 + 3]!;
            const [tiltX, baseRotZ, revSpeed, ringSpinSpeed, planeYawSpeed] = ATOM_RINGS[ringIdx]!;

            // 1) Continuous revolution around the ring ellipse
            const orbAngle = baseAngle + driftTime * revSpeed;
            const px = Math.cos(orbAngle) * rx;
            const py = Math.sin(orbAngle) * ry;

            // 2) Independent continuous rotation of the ring within its orbital plane
            const rotZ = baseRotZ + driftTime * ringSpinSpeed;
            const rx1 = px * Math.cos(rotZ) - py * Math.sin(rotZ);
            const ry1 = px * Math.sin(rotZ) + py * Math.cos(rotZ);

            // 3) Tilted orbital plane centered on nucleus + independent azimuthal precession
            const ty1 = ry1 * Math.cos(tiltX);
            const tz1 = ry1 * Math.sin(tiltX);
            const yaw = ringIdx * 1.05 + driftTime * planeYawSpeed;
            const cosY = Math.cos(yaw);
            const sinY = Math.sin(yaw);
            ax = rx1 * cosY + tz1 * sinY;
            ay = ty1;
            az = -rx1 * sinY + tz1 * cosY;
          }

          if (fromKey === "atom") {
            fx = ax;
            fy = ay;
            fz = az;
          }
          if (toKey === "atom") {
            tx = ax;
            ty = ay;
            tz = az;
          }
        }

        // Smooth position interpolation + curved orbital dispersal
        const ix = fx + (tx - fx) * localMix;
        const iy = fy + (ty - fy) * localMix;
        const iz = fz + (tz - fz) * localMix;

        const swX = ix * cosSwirl - iz * sinSwirl;
        const swZ = ix * sinSwirl + iz * cosSwirl;

        const bx = swX + dispersal[k]! * scatterStrength;
        const by = iy + dispersal[k + 1]! * scatterStrength;
        const bz = swZ + dispersal[k + 2]! * scatterStrength;

        // Multi-frequency independent smooth oscillation per particle
        const ph1 = i * 0.073 + driftTime;
        const ph2 = i * 0.191 + driftTime * 1.63;
        const ph3 = i * 0.317 + driftTime * 2.37;
        arr[k] = bx + Math.sin(ph1) * vibAmp + Math.cos(ph2) * fineVibAmp + Math.sin(ph3) * tertiaryAmp;
        arr[k + 1] = by + Math.cos(ph1 * 0.93) * vibAmp + Math.sin(ph2 * 1.09) * fineVibAmp + Math.cos(ph3 * 0.87) * tertiaryAmp;
        arr[k + 2] = bz + Math.sin(ph1 * 0.79) * vibAmp + Math.cos(ph2 * 0.88) * fineVibAmp + Math.sin(ph3 * 1.13) * tertiaryAmp;
      }
      posAttr.needsUpdate = true;

      // Gentle overall group rotation across formations
      points.rotation.y = t * 0.17 + p * 0.95;
      points.rotation.x = Math.sin(t * 0.24) * 0.095;

      const isLight = !document.documentElement.classList.contains("dark");
      const baseOpacity = isLight ? 0.78 : 0.92;
      points.scale.setScalar(p > 0.92 ? Math.max(0.84, 1 - (p - 0.92) * 1.2) : 1);
      material.opacity = p > 0.93 ? Math.max(0.32, baseOpacity - (p - 0.93) * 4.0) : baseOpacity;

      renderer.render(scene, camera);
    };

    const onResize = () => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    window.addEventListener("resize", onResize);
    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", onResize);
      themeObserver.disconnect();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      container.innerHTML = "";
    };
  }, [reducedMotion]);

  if (reducedMotion || webglFailed) {
    return <StaticParticleSvgFallback activeScene={activeScene} />;
  }

  return (
    <div
      ref={containerRef}
      data-testid="particle-webgl-canvas"
      aria-hidden="true"
      className="h-full w-full"
    />
  );
}

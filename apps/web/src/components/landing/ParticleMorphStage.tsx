"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";

export type ParticleSceneIndex = 0 | 1 | 2 | 3;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Generates deterministic correlated point clouds across 4 scientific forms:
 * 0: Fibonacci Sphere (outer shell), 1: DNA Double Helix,
 * 2: Laboratory Glassware (flasks + meniscus), 3: Atom / Elliptical Orbitals.
 */
function buildMorphTargets(count: number) {
  const sphere = new Float32Array(count * 3);
  const dna = new Float32Array(count * 3);
  const flask = new Float32Array(count * 3);
  const atom = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);

  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const green = new THREE.Color("#28C76F");
  const whiteHighlight = new THREE.Color("#E8FFF2");

  for (let i = 0; i < count; i += 1) {
    const idx3 = i * 3;
    const tNorm = i / Math.max(1, count - 1);

    // Pseudo-random deterministic jitter per particle index
    const seedA = Math.sin(i * 12.9898 + 1.23) * 43758.5453;
    const randA = seedA - Math.floor(seedA);
    const seedB = Math.sin(i * 78.233 + 4.56) * 19341.123;
    const randB = seedB - Math.floor(seedB);

    // 0: Fibonacci spherical shell (hollow outer shell)
    const y = 1 - tNorm * 2;
    const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i;
    const rShell = 1.65 + (randA - 0.5) * 0.08;
    sphere[idx3] = Math.cos(theta) * radiusAtY * rShell;
    sphere[idx3 + 1] = y * rShell;
    sphere[idx3 + 2] = Math.sin(theta) * radiusAtY * rShell;

    // 1: DNA double helix + connecting base-pair rungs
    const rungBucket = i % 11;
    const helixY = (tNorm - 0.5) * 3.8;
    const helixAngle = tNorm * Math.PI * 6.5;
    if (rungBucket === 0 || rungBucket === 5) {
      const bridge = randB * 2 - 1;
      dna[idx3] = Math.cos(helixAngle) * 0.88 * bridge;
      dna[idx3 + 1] = helixY + (randA - 0.5) * 0.04;
      dna[idx3 + 2] = Math.sin(helixAngle) * 0.88 * bridge;
    } else {
      const strandSign = i % 2 === 0 ? 1 : -1;
      const spread = (randA - 0.5) * 0.14;
      dna[idx3] = Math.cos(helixAngle + (strandSign < 0 ? Math.PI : 0)) * (0.9 + spread);
      dna[idx3 + 1] = helixY + (randB - 0.5) * 0.05;
      dna[idx3 + 2] = Math.sin(helixAngle + (strandSign < 0 ? Math.PI : 0)) * (0.9 + spread);
    }

    // 2: Laboratory glassware (Erlenmeyer flask left + Volumetric flask right)
    if (i % 5 !== 0) {
      // Conical Erlenmeyer flask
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
      // Secondary tall beaker / volumetric flask
      const h = randB;
      const rSec = h < 0.48 ? 0.62 * Math.sin((h / 0.48) * Math.PI * 0.85) + 0.18 : 0.16;
      const angle = randA * Math.PI * 2;
      flask[idx3] = Math.cos(angle) * rSec + 0.88;
      flask[idx3 + 1] = (h - 0.48) * 2.9;
      flask[idx3 + 2] = Math.sin(angle) * rSec;
    }

    // 3: Atom / Orbital structure (central nucleus + 3 tilted elliptical rings)
    if (i < count * 0.16) {
      const phi = randA * Math.PI * 2;
      const cosTheta = randB * 2 - 1;
      const sinTheta = Math.sqrt(Math.max(0, 1 - cosTheta * cosTheta));
      const rn = 0.34 * Math.cbrt(((i * 7) % 100) / 100 + 0.1);
      atom[idx3] = Math.cos(phi) * sinTheta * rn;
      atom[idx3 + 1] = cosTheta * rn;
      atom[idx3 + 2] = Math.sin(phi) * sinTheta * rn;
    } else {
      const orbitIdx = i % 3;
      const angle = tNorm * Math.PI * 24 + randA * 0.25;
      const rx = 1.95 + (randB - 0.5) * 0.08;
      const ry = 0.72 + (randA - 0.5) * 0.08;
      const px = Math.cos(angle) * rx;
      const py = Math.sin(angle) * ry;
      const tilt = orbitIdx === 0 ? 0.52 : orbitIdx === 1 ? -0.52 : 1.52;
      const rotZ = orbitIdx === 0 ? 0.42 : orbitIdx === 1 ? -0.42 : 0.04;
      const x1 = px * Math.cos(rotZ) - py * Math.sin(rotZ);
      const y1 = px * Math.sin(rotZ) + py * Math.cos(rotZ);
      atom[idx3] = x1;
      atom[idx3 + 1] = y1 * Math.cos(tilt);
      atom[idx3 + 2] = y1 * Math.sin(tilt);
    }

    // Restrained green with subtle white highlight variance
    const mix = randA > 0.86 ? (randB * 0.55) : 0;
    const c = green.clone().lerp(whiteHighlight, mix);
    colors[idx3] = c.r;
    colors[idx3 + 1] = c.g;
    colors[idx3 + 2] = c.b;
  }

  return { sphere, dna, flask, atom, colors };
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
          <g fill="none" stroke="#28C76F" strokeWidth="1.6" strokeDasharray="3 6">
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
            <ellipse cx="180" cy="180" rx="132" ry="48" transform="rotate(-25 180 180)" />
            <ellipse cx="180" cy="180" rx="132" ry="48" transform="rotate(35 180 180)" />
            <ellipse cx="180" cy="180" rx="132" ry="48" transform="rotate(90 180 180)" strokeOpacity="0.65" />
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
    camera.position.z = isMobile ? 6.4 : 5.2;

    const targets = buildMorphTargets(count);
    const positions = new Float32Array(targets.sphere);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(targets.colors, 3));

    const material = new THREE.PointsMaterial({
      size: isMobile ? 0.042 : 0.036,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      sizeAttenuation: true,
      depthWrite: false,
    });

    const points = new THREE.Points(geometry, material);
    scene.add(points);

    let rafId = 0;
    let smoothedProgress = progressRef.current;
    const clock = new THREE.Clock();

    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      if (document.hidden) return;

      const t = clock.getElapsedTime();
      smoothedProgress += (progressRef.current - smoothedProgress) * 0.09;
      const p = smoothedProgress;

      // Scroll intervals: 0-0.22 sphere, 0.22-0.45 DNA, 0.45-0.68 flask, 0.68-0.88+ atom
      let fromArr = targets.sphere;
      let toArr = targets.sphere;
      let localMix = 0;

      if (p < 0.22) {
        fromArr = targets.sphere;
        toArr = targets.dna;
        localMix = smoothstep(0.14, 0.22, p);
      } else if (p < 0.45) {
        fromArr = targets.dna;
        toArr = targets.flask;
        localMix = smoothstep(0.36, 0.45, p);
      } else if (p < 0.68) {
        fromArr = targets.flask;
        toArr = targets.atom;
        localMix = smoothstep(0.58, 0.68, p);
      } else {
        fromArr = targets.atom;
        toArr = targets.atom;
        localMix = 1;
      }

      const posAttr = geometry.getAttribute("position") as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const amp = isMobile ? 0.012 : 0.022;

      for (let i = 0; i < count; i += 1) {
        const k = i * 3;
        const bx = fromArr[k]! + (toArr[k]! - fromArr[k]!) * localMix;
        const by = fromArr[k + 1]! + (toArr[k + 1]! - fromArr[k + 1]!) * localMix;
        const bz = fromArr[k + 2]! + (toArr[k + 2]! - fromArr[k + 2]!) * localMix;

        const phase = i * 0.07 + t * 0.85;
        arr[k] = bx + Math.sin(phase) * amp;
        arr[k + 1] = by + Math.cos(phase * 0.9) * amp;
        arr[k + 2] = bz + Math.sin(phase * 0.7) * amp;
      }
      posAttr.needsUpdate = true;

      points.rotation.y = t * 0.12 + p * 0.8;
      points.rotation.x = Math.sin(t * 0.18) * 0.08;
      points.scale.setScalar(p > 0.88 ? Math.max(0.78, 1 - (p - 0.88) * 1.4) : 1);
      material.opacity = p > 0.9 ? Math.max(0.25, 0.92 - (p - 0.9) * 5) : 0.92;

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

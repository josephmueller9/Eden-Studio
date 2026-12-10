import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { buildManifest, type BuildManifest, type EdenProject } from '@eden/core';
import { applyLighting, buildWorld, disposeObject, Materials } from './scene';

/** Orbitable 3D preview of a map, built from the same manifest the Unity bridge uses. */
export function Preview3D({ project, mapId, manifest: given }: { project?: EdenProject; mapId?: string; manifest?: BuildManifest }) {
  const manifest = useMemo(() => given ?? (project && mapId ? buildManifest(project, mapId) : null), [given, project, mapId]);
  return manifest ? <ManifestView manifest={manifest} /> : null;
}

export function ManifestView({ manifest, testId = 'preview-3d' }: { manifest: BuildManifest; testId?: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const ctxRef = useRef<{ renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; controls: OrbitControls } | null>(null);

  // renderer lifetime
  useEffect(() => {
    const host = hostRef.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch (e) {
      setError(`3D is not available in this browser: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(renderer.domElement);
    renderer.domElement.dataset.testid = `${testId}-canvas`;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 5000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI * 0.49;
    ctxRef.current = { renderer, scene, camera, controls };
    const resize = () => {
      const w = host.clientWidth || 300;
      const h = host.clientHeight || 300;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();
    let raf = 0;
    const loop = () => {
      controls.update();
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      ctxRef.current = null;
    };
  }, [testId]);

  // content
  const framed = useRef<string | null>(null);
  useEffect(() => {
    const c = ctxRef.current;
    if (!c) return;
    const mats = new Materials(manifest.visual);
    const world = buildWorld(manifest, mats);
    c.scene.add(world);
    const center = new THREE.Vector3(manifest.mapWidth / 2, 0, -manifest.mapHeight / 2);
    const size = Math.max(manifest.mapWidth, manifest.mapHeight);
    applyLighting(c.scene, manifest.visual, center, size);
    if (framed.current !== manifest.mapId) {
      framed.current = manifest.mapId;
      c.controls.target.copy(center);
      c.camera.position.set(center.x, size * 0.75, center.z + size * 0.75);
    }
    return () => {
      c.scene.remove(world);
      disposeObject(world);
      mats.dispose();
    };
  }, [manifest]);

  return (
    <div ref={hostRef} style={{ position: 'absolute', inset: 0 }} data-testid={testId}>
      {error && <div className="notice warn" style={{ margin: 12 }}>{error}</div>}
    </div>
  );
}

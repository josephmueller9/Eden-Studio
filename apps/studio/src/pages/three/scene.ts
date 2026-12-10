/**
 * Three.js representation of a build manifest (the same data the Unity bridge consumes).
 *
 * Engine coordinates are Unity-style (left-handed, Y up, Z = mapHeight - y). Three.js is
 * right-handed, so Z is negated here; that also turns Unity front faces into Three front faces.
 */
import * as THREE from 'three';
import { brushTrees, fromEngine, propValue, type BuildEntity, type BuildManifest, type BuildMesh, type BuildVisual } from '@eden/core';

export const toThree = (x: number, y: number, z: number) => new THREE.Vector3(x, y, -z);

/** Map coordinates (meters, y down) to Three world. */
export const mapToThree = (p: { x: number; y: number }, mapHeight: number, y = 0) => new THREE.Vector3(p.x, y, p.y - mapHeight);
export const threeToMap = (v: THREE.Vector3, mapHeight: number) => ({ x: v.x, y: v.z + mapHeight });

export type StyleId = 'realistic' | 'cel' | 'flat' | 'painterly' | 'stylized';
export const SUPPORTED_STYLES: StyleId[] = ['realistic', 'cel', 'flat', 'painterly'];

function adjustSaturation(hex: string, saturation: number): THREE.Color {
  const c = new THREE.Color(hex);
  if (saturation === 1) return c;
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, Math.min(1, Math.max(0, hsl.s * saturation)), hsl.l);
  return c;
}

let gradientCache: { steps: number; tex: THREE.DataTexture } | null = null;
function toonGradient(steps: number): THREE.DataTexture {
  if (gradientCache?.steps === steps) return gradientCache.tex;
  const n = Math.max(2, Math.min(8, Math.round(steps)));
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const v = Math.round(((i + 1) / n) * 255);
    data.set([v, v, v, 255], i * 4);
  }
  const tex = new THREE.DataTexture(data, n, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  gradientCache = { steps, tex };
  return tex;
}

/**
 * Light ramp for the painterly style: `steps` bands whose edges blend over `softness`, running from the
 * shadow tint (unlit side) to white (lit side). Sampled by dot(normal, light) like Three's toon ramp.
 */
export function painterlyRamp(steps: number, softness: number, shadowTint: string): THREE.DataTexture {
  const n = 256;
  const bands = Math.max(1, Math.min(8, Math.round(steps)));
  const soft = Math.max(0.001, Math.min(1, softness));
  const tint = new THREE.Color(shadowTint);
  const data = new Uint8Array(n * 4);
  const smooth = (a: number, b: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let i = 0; i < n; i++) {
    // coordinate = dot(N, L) * 0.5 + 0.5; only the lit half (dot > 0) gets brighter bands
    const lit = Math.max(0, (i / (n - 1) - 0.5) * 2);
    const pos = lit * bands;
    const k = Math.floor(pos);
    const f = pos - k;
    const v = Math.min(1, (k + smooth(1 - soft, 1, f)) / bands);
    const c = tint.clone().lerp(new THREE.Color(1, 1, 1), 0.25 + 0.75 * v);
    data.set([Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255), 255], i * 4);
  }
  const tex = new THREE.DataTexture(data, n, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Painterly anime material: toon light ramp with coloured shadows, rim light and world-space brush-stroke colour variation. */
function painterlyMaterial(params: THREE.MeshToonMaterialParameters, v: BuildVisual, ramp: THREE.DataTexture): THREE.MeshToonMaterial {
  const m = new THREE.MeshToonMaterial({ ...params, gradientMap: ramp });
  const uniforms = {
    edenRimColor: { value: new THREE.Color(v.rimColor) },
    edenRimStrength: { value: v.rimStrength },
    edenBrushStrength: { value: v.brushStrength },
    edenBrushScale: { value: Math.max(0.1, v.brushScale) },
  };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying vec3 vEdenWorld;\nvoid main() {')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 edenW = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          edenW = instanceMatrix * edenW;
        #endif
        vEdenWorld = ( modelMatrix * edenW ).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `varying vec3 vEdenWorld;
        uniform vec3 edenRimColor;
        uniform float edenRimStrength;
        uniform float edenBrushStrength;
        uniform float edenBrushScale;
        float edenHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
        float edenNoise( vec2 p ) {
          vec2 i = floor( p ); vec2 f = fract( p ); vec2 u = f * f * ( 3.0 - 2.0 * f );
          return mix( mix( edenHash( i ), edenHash( i + vec2( 1.0, 0.0 ) ), u.x ), mix( edenHash( i + vec2( 0.0, 1.0 ) ), edenHash( i + vec2( 1.0, 1.0 ) ), u.x ), u.y );
        }
        void main() {`,
      )
      .replace('#include <gradientmap_pars_fragment>', `#ifdef USE_GRADIENTMAP
          uniform sampler2D gradientMap;
        #endif
        vec3 getGradientIrradiance( vec3 normal, vec3 lightDirection ) {
          float dotNL = dot( normal, lightDirection );
          vec2 coord = vec2( dotNL * 0.5 + 0.5, 0.0 );
          #ifdef USE_GRADIENTMAP
            return texture2D( gradientMap, coord ).rgb;
          #else
            return vec3( 1.0 );
          #endif
        }`)
      .replace(
        '#include <opaque_fragment>',
        `{
          // brush strokes: two octaves of noise stretched along one direction, plus height so walls vary too
          vec2 bp = vec2( vEdenWorld.x + vEdenWorld.y * 0.6, vEdenWorld.z * 2.2 - vEdenWorld.y * 0.4 ) / edenBrushScale;
          float stroke = edenNoise( bp ) * 0.65 + edenNoise( bp * 2.7 + 13.1 ) * 0.35;
          outgoingLight *= 1.0 + edenBrushStrength * ( stroke - 0.5 ) * 1.4;
          vec3 edenV = normalize( vViewPosition );
          float rim = pow( 1.0 - clamp( dot( normalize( normal ), edenV ), 0.0, 1.0 ), 3.0 );
          outgoingLight += edenRimColor * rim * edenRimStrength * 0.8;
        }
        #include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => 'eden-painterly';
  return m;
}

/** Vertical sky gradient for the painterly style. */
export function skyGradient(top: string, horizon: string): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 2;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, top);
  g.addColorStop(0.75, horizon);
  g.addColorStop(1, horizon);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 2, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Material factory following the visual profile (shared by preview, playground and playtest). */
export class Materials {
  private cache = new Map<string, THREE.Material>();
  private ramp: THREE.DataTexture | null = null;
  constructor(readonly visual: BuildVisual) {}

  get style(): StyleId {
    return (SUPPORTED_STYLES.includes(this.visual.style as StyleId) ? this.visual.style : 'realistic') as StyleId;
  }

  get(color: string, opts: { transparent?: number; emissive?: string } = {}): THREE.Material {
    const key = `${color}|${opts.transparent ?? 1}|${opts.emissive ?? ''}`;
    let m = this.cache.get(key);
    if (m) return m;
    const c = adjustSaturation(color, this.visual.saturation);
    const common = { color: c, transparent: opts.transparent !== undefined && opts.transparent < 1, opacity: opts.transparent ?? 1 };
    switch (this.style) {
      case 'cel':
        m = new THREE.MeshToonMaterial({ ...common, gradientMap: toonGradient(this.visual.toonSteps) });
        break;
      case 'flat':
        m = new THREE.MeshLambertMaterial({ ...common, flatShading: true });
        break;
      case 'painterly':
        this.ramp ??= painterlyRamp(this.visual.toonSteps, this.visual.bandSoftness, this.visual.shadowTint);
        m = painterlyMaterial(common, this.visual, this.ramp);
        break;
      default:
        m = new THREE.MeshStandardMaterial({ ...common, roughness: 0.85, metalness: 0.05 });
    }
    if (opts.emissive && 'emissive' in m) (m as THREE.MeshStandardMaterial).emissive = new THREE.Color(opts.emissive);
    this.cache.set(key, m);
    return m;
  }

  outline(): THREE.Material {
    let m = this.cache.get('__outline');
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color: new THREE.Color(this.visual.outlineColor), side: THREE.BackSide });
      this.cache.set('__outline', m);
    }
    return m;
  }

  dispose(): void {
    this.cache.forEach((m) => m.dispose());
    this.cache.clear();
    this.ramp?.dispose();
    this.ramp = null;
  }
}

/** Adds an inverted-hull outline to a mesh when the profile asks for outlines. */
export function addOutline(mesh: THREE.Mesh, mats: Materials): void {
  if (!mats.visual.outlineEnabled || mats.style === 'realistic') return;
  const hull = new THREE.Mesh(mesh.geometry, mats.outline());
  const w = mats.visual.outlineWidth;
  hull.scale.setScalar(1 + Math.max(0.01, w * 0.04));
  hull.name = 'outline';
  hull.castShadow = false;
  mesh.add(hull);
}

export function meshGeometry(m: Pick<BuildMesh, 'vertices' | 'triangles'>): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(m.vertices.length);
  for (let i = 0; i < m.vertices.length; i += 3) {
    pos[i] = m.vertices[i];
    pos[i + 1] = m.vertices[i + 1];
    pos[i + 2] = -m.vertices[i + 2];
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  // Mirroring Z (left-handed engine space -> right-handed Three.js space) flips which side of a
  // triangle is the front, so the winding is reversed to keep top faces up and walls outward.
  const idx: number[] = new Array(m.triangles.length);
  for (let i = 0; i < m.triangles.length; i += 3) {
    idx[i] = m.triangles[i];
    idx[i + 1] = m.triangles[i + 2];
    idx[i + 2] = m.triangles[i + 1];
  }
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Lights, fog and background for a visual profile. Returns objects to add to the scene. */
export function applyLighting(scene: THREE.Scene, visual: BuildVisual, center: THREE.Vector3, size: number): THREE.DirectionalLight {
  for (const o of [...scene.children]) if (o.userData.edenLight) scene.remove(o);
  // painterly: light from below takes the shadow colour, so shaded sides turn cool instead of grey
  const groundLight = visual.style === 'painterly' ? new THREE.Color(visual.shadowTint).multiplyScalar(0.55) : new THREE.Color('#3b3a30');
  const ambient = new THREE.HemisphereLight(new THREE.Color(visual.ambientColor), groundLight, visual.ambientIntensity * 1.6);
  ambient.userData.edenLight = true;
  scene.add(ambient);
  const sun = new THREE.DirectionalLight(new THREE.Color(visual.sunColor), visual.sunIntensity * 2.2);
  const pitch = THREE.MathUtils.degToRad(visual.sunPitch);
  const yaw = THREE.MathUtils.degToRad(visual.sunYaw);
  const dist = size;
  sun.position.set(center.x + Math.sin(yaw) * Math.cos(pitch) * dist, Math.sin(pitch) * dist, center.z - Math.cos(yaw) * Math.cos(pitch) * dist);
  sun.target.position.copy(center);
  sun.castShadow = visual.shadowsEnabled;
  sun.shadow.mapSize.set(2048, 2048);
  const half = size * 0.6;
  Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: dist * 3 });
  sun.shadow.bias = -0.0005;
  (sun.shadow as unknown as { intensity: number }).intensity = visual.shadowStrength;
  sun.userData.edenLight = true;
  sun.target.userData.edenLight = true;
  scene.add(sun, sun.target);
  scene.fog = visual.fogEnabled ? new THREE.FogExp2(new THREE.Color(visual.fogColor), visual.fogDensity) : null;
  const prev = scene.background;
  if (prev instanceof THREE.Texture) prev.dispose();
  const sky = visual.style === 'painterly' ? skyGradient(visual.skyTop, visual.skyHorizon) : null;
  scene.background = sky ?? new THREE.Color(visual.fogEnabled ? visual.fogColor : '#9cc3e4');
  return sun;
}

const entityHeight = (typeId: string) =>
  ({ turret: 6, structure: 4, boss: 3.2, monster: 1.6, vendor: 2.2, npc: 1.8, 'player-spawn': 0.2, 'minion-spawner': 0.3, objective: 2, 'treasure-chest': 0.8, portal: 2.6, 'interaction-point': 1, 'environment-object': 3 })[typeId] ?? 1.5;

/** Placeholder model for an entity type (no external assets needed). */
export function placeholderModel(typeId: string, radius: number, color: string, mats: Materials, teamColor?: string, extra?: { visual?: string }): THREE.Object3D {
  const g = new THREE.Group();
  const mat = mats.get(color);
  const accent = mats.get(teamColor ?? '#dddddd');
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, y: number, outline = true) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.y = y;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (outline) addOutline(mesh, mats);
    g.add(mesh);
    return mesh;
  };
  const r = Math.max(0.3, radius);
  switch (typeId) {
    case 'player-spawn':
      add(new THREE.CylinderGeometry(r, r, 0.15, 32), accent, 0.075, false);
      add(new THREE.TorusGeometry(r * 0.7, 0.08, 8, 32).rotateX(Math.PI / 2), mat, 0.18, false);
      break;
    case 'minion-spawner':
      add(new THREE.CylinderGeometry(r, r * 1.1, 0.3, 6), accent, 0.15);
      add(new THREE.CylinderGeometry(0.05, 0.05, 2.4, 6), mats.get('#555555'), 1.2, false);
      add(new THREE.BoxGeometry(0.8, 0.5, 0.05), accent, 2.1, false).position.x = 0.4;
      break;
    case 'turret':
      add(new THREE.CylinderGeometry(r * 0.55, r * 0.8, 5, 10), mat, 2.5);
      add(new THREE.CylinderGeometry(r * 0.8, r * 0.6, 1, 10), accent, 5.5);
      break;
    case 'structure':
      add(new THREE.BoxGeometry(r * 1.6, 3.5, r * 1.6), mat, 1.75);
      add(new THREE.ConeGeometry(r * 1.2, 1.5, 4).rotateY(Math.PI / 4), accent, 4.25);
      break;
    case 'monster':
    case 'boss': {
      const s = typeId === 'boss' ? 1.8 : 1;
      add(new THREE.CapsuleGeometry(0.45 * s, 0.6 * s, 6, 12), mat, 0.75 * s);
      add(new THREE.ConeGeometry(0.15 * s, 0.4 * s, 6), mats.get('#eeeeee'), 1.55 * s).position.x = 0.25 * s;
      break;
    }
    case 'vendor':
      add(new THREE.BoxGeometry(1.6, 1, 1), mat, 0.5);
      add(new THREE.ConeGeometry(1.2, 0.8, 4).rotateY(Math.PI / 4), accent, 1.6);
      break;
    case 'npc':
      add(new THREE.CapsuleGeometry(0.35, 0.9, 6, 12), mat, 0.8);
      break;
    case 'objective':
      add(new THREE.OctahedronGeometry(0.9), mats.get(color, { emissive: '#332200' }), 1.6);
      break;
    case 'treasure-chest':
      add(new THREE.BoxGeometry(1, 0.7, 0.7), mats.get('#8d5a2b'), 0.35);
      break;
    case 'portal':
      add(new THREE.TorusGeometry(1.1, 0.18, 10, 32), mats.get(color, { emissive: '#220044' }), 1.3);
      break;
    case 'interaction-point':
      add(new THREE.SphereGeometry(0.35, 16, 12), mats.get(color, { emissive: '#222222' }), 1);
      break;
    case 'environment-object':
      if (extra?.visual === 'rock') add(new THREE.DodecahedronGeometry(r * 0.8), mats.get('#8a8a80'), r * 0.5);
      else {
        add(new THREE.CylinderGeometry(0.2, 0.3, 1.6, 8), mats.get('#6b4a2b'), 0.8);
        add(new THREE.ConeGeometry(r, 3, 9), mats.get('#3f7f3a'), 3);
      }
      break;
    default:
      add(new THREE.BoxGeometry(r, r, r), mat, r / 2);
  }
  g.userData.height = entityHeight(typeId);
  return g;
}

/** Static scene of a manifest: ground, walls, water, decoration, zones and entity placeholders. */
export function buildWorld(manifest: BuildManifest, mats: Materials, opts: { entities?: boolean; zones?: boolean } = {}): THREE.Group {
  const root = new THREE.Group();
  root.name = 'world';
  for (const m of manifest.meshes) {
    const geo = meshGeometry(m);
    const color = m.kind === 'ground' ? manifest.visual.ground : m.kind === 'water' ? manifest.visual.water : m.kind === 'wall' ? (m.color ?? manifest.visual.wall) : m.color;
    const mat = m.kind === 'water' ? mats.get(color, { transparent: 0.85 }) : mats.get(color);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `${m.kind}:${m.id}`;
    mesh.receiveShadow = true;
    mesh.castShadow = m.kind === 'wall';
    if (m.kind === 'wall') addOutline(mesh, mats);
    root.add(mesh);
  }
  if (opts.zones !== false) {
    for (const z of manifest.zones) {
      if (!z.triangles.length) continue;
      const geo = meshGeometry(z);
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: zoneColor(z.zoneType), transparent: true, opacity: 0.22, depthWrite: false }));
      mesh.position.y = 0.04;
      mesh.name = `zone:${z.id}`;
      root.add(mesh);
    }
    // brush drawn as dense trees (same positions as the Unity scene)
    const trees = brushTrees(manifest);
    if (trees.length) {
      const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.11, 1.8, 6), mats.get('#6b4a2b'), trees.length);
      const crown = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), mats.get('#2f6b2f'), trees.length);
      const m = new THREE.Matrix4();
      trees.forEach((t, i) => {
        m.compose(toThree(t.x, 0.9 * t.scale, t.z), new THREE.Quaternion(), new THREE.Vector3(1, t.scale, 1));
        trunk.setMatrixAt(i, m);
        m.compose(toThree(t.x, 2.5 * t.scale, t.z), new THREE.Quaternion(), new THREE.Vector3(1.15 * t.scale, 0.95 * t.scale, 1.15 * t.scale));
        crown.setMatrixAt(i, m);
      });
      trunk.castShadow = crown.castShadow = true;
      crown.name = 'brush-trees';
      trunk.raycast = crown.raycast = () => undefined;
      root.add(trunk, crown);
    }
  }
  if (opts.entities !== false) {
    for (const e of manifest.entities) root.add(entityObject(manifest, e, mats));
  }
  return root;
}

export function zoneColor(zoneType: string): string {
  return ({ safe: '#4dabf7', healing: '#51cf66', restricted: '#fa5252', pvp: '#e64980', 'boss-arena': '#862e9c', grove: '#2b8a3e' } as Record<string, string>)[zoneType] ?? '#adb5bd';
}

const TYPE_COLORS: Record<string, string> = {
  'player-spawn': '#2f9e44',
  monster: '#c92a2a',
  boss: '#862e9c',
  'minion-spawner': '#f08c00',
  turret: '#495057',
  structure: '#868e96',
  vendor: '#e8a33d',
  npc: '#1c7ed6',
  objective: '#fab005',
  'treasure-chest': '#8d5a2b',
  portal: '#7048e8',
  'interaction-point': '#15aabf',
  'environment-object': '#5c940d',
};

export function entityObject(manifest: BuildManifest, e: BuildEntity, mats: Materials): THREE.Object3D {
  const team = manifest.teams.find((t) => t.id === e.team)?.color;
  const visual = propValue(e.props, 'visual');
  const obj = placeholderModel(e.typeId, e.radius, TYPE_COLORS[e.typeId] ?? manifest.visual.accent, mats, team, { visual: typeof visual === 'string' ? visual : undefined });
  const p = fromEngine(e.position, manifest.mapHeight);
  obj.position.copy(mapToThree(p, manifest.mapHeight, e.position.y));
  obj.rotation.y = -THREE.MathUtils.degToRad(e.yaw);
  obj.scale.setScalar(e.scale);
  obj.name = `entity:${e.id}`;
  obj.userData.entityId = e.id;
  return obj;
}

export function disposeObject(o: THREE.Object3D): void {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.geometry && c.name !== 'outline') m.geometry.dispose();
  });
}

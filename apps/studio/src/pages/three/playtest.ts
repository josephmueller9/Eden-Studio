/**
 * Browser playtest: runs the deterministic reference simulation and renders it with Three.js
 * using the configured movement, camera and visual profile.
 */
import * as THREE from 'three';
import { fromEngine, propValue, Simulation, type BuildManifest, type SimEvent, type SimUnit } from '@eden/core';
import { applyLighting, buildWorld, disposeObject, mapToThree, Materials, placeholderModel, threeToMap } from './scene';

export interface PlaytestHud {
  time: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  gold: number;
  xp: number;
  inventory: string[];
  /** Bag items that can be used (potions), with how many. */
  usable: { id: string; name: string; count: number }[];
  equipped: string[];
  level: number;
  shield: number;
  team: string;
  zones: string[];
  target: { name: string; hp: number; maxHp: number } | null;
  messages: string[];
  ended: { winner: string } | null;
  notice: string | null;
  vendor: { id: string; name: string; items: { id: string; name: string; price: number; note: string }[] } | null;
  fps: number;
}

const UNIT_TYPE: Record<string, string> = { player: 'npc', monster: 'monster', boss: 'boss', minion: 'npc', turret: 'turret', structure: 'structure', capture: 'objective' };
const UNIT_COLOR: Record<string, string> = { player: '#f8f9fa', monster: '#c92a2a', boss: '#862e9c', minion: '#adb5bd', turret: '#495057', structure: '#868e96', capture: '#fcc419' };
/** Text over dropped gold: your team's (blue), the enemy's (red), anyone's (white). */
export const DROP_TEXT = { ally: '#4dabf7', enemy: '#ff6b6b', anyone: '#ffffff' };
const INTERACTABLE = new Set(['vendor', 'npc', 'treasure-chest', 'interaction-point', 'portal', 'objective']);

interface UnitView {
  obj: THREE.Object3D;
  bar: THREE.Group;
  fill: THREE.Mesh;
  last: THREE.Vector3;
  /** Capture points: ring showing the owning team. */
  ring?: THREE.Mesh;
}

interface DropView {
  obj: THREE.Group;
  label: THREE.Sprite;
  color: string;
}

function textSprite(text: string, color: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 48;
  const g = c.getContext('2d');
  if (g) {
    g.font = 'bold 30px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 6;
    g.strokeStyle = 'rgba(0,0,0,0.85)';
    g.strokeText(text, 64, 24);
    g.fillStyle = color;
    g.fillText(text, 64, 24);
  }
  const tex = new THREE.CanvasTexture(c);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(2.4, 0.9, 1);
  s.renderOrder = 20;
  return s;
}

export class PlaytestRuntime {
  sim: Simulation;
  paused = false;
  speed = 1;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private mats: Materials;
  private world: THREE.Group;
  private units = new Map<string, UnitView>();
  private drops = new Map<string, DropView>();
  private fog: { mesh: THREE.Mesh; canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; cols: number; rows: number; at: number } | null = null;
  private raf = 0;
  private lastT = 0;
  private acc = 0;
  private hudT = 0;
  private frames = 0;
  private fps = 0;
  private fpsT = 0;
  private camTarget = new THREE.Vector3();
  private camDist: number;
  private facing = 0;
  private keys = new Set<string>();
  private keyT = 0;
  private pointer = { x: 0, y: 0, inside: false };
  private pinch: { dist: number; start: number } | null = null;
  private touches = new Map<number, { x: number; y: number }>();
  private pendingInteract: string | null = null;
  private notice: string | null = null;
  private noticeAt = 0;
  private vendor: PlaytestHud['vendor'] = null;
  private clickMarker: THREE.Mesh;
  private ro: ResizeObserver;
  private ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private raycaster = new THREE.Raycaster();
  private disposed = false;

  constructor(
    private host: HTMLElement,
    readonly manifest: BuildManifest,
    private opts: { seed: number; onHud: (h: PlaytestHud) => void; onEvents: (e: SimEvent[]) => void },
  ) {
    this.sim = new Simulation(manifest, { seed: opts.seed });
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.dataset.testid = 'playtest-canvas';
    this.renderer.domElement.style.touchAction = 'none';
    const p = manifest.player;
    this.camera = new THREE.PerspectiveCamera(p.cameraFov, 1, 0.1, 4000);
    this.camDist = p.cameraDistance;
    this.mats = new Materials(manifest.visual);
    this.world = buildWorld(manifest, this.mats, { entities: false });
    this.scene.add(this.world);
    // static entities (units such as monsters and turrets are drawn from the simulation)
    for (const e of manifest.entities) {
      if (['monster', 'boss', 'turret', 'structure', 'capture-point'].includes(e.typeId)) continue;
      const team = manifest.teams.find((t) => t.id === e.team)?.color;
      const visual = propValue(e.props, 'visual');
      const obj = placeholderModel(e.typeId, e.radius, '#8f8f8f', this.mats, team, { visual: typeof visual === 'string' ? visual : undefined });
      obj.position.copy(mapToThree(fromEngine(e.position, manifest.mapHeight), manifest.mapHeight));
      obj.rotation.y = -THREE.MathUtils.degToRad(e.yaw);
      obj.userData.entityId = e.id;
      obj.userData.typeId = e.typeId;
      this.scene.add(obj);
    }
    const size = Math.max(manifest.mapWidth, manifest.mapHeight);
    applyLighting(this.scene, manifest.visual, new THREE.Vector3(manifest.mapWidth / 2, 0, -manifest.mapHeight / 2), size);
    this.clickMarker = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.45, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffe066', transparent: true, opacity: 0 }));
    this.clickMarker.position.y = 0.06;
    this.scene.add(this.clickMarker);
    if (this.sim.sight) {
      // fog of war: a dark layer over everything the player's team does not see
      const cols = Math.min(72, Math.ceil(manifest.mapWidth / 1.5));
      const rows = Math.min(72, Math.ceil(manifest.mapHeight / 1.5));
      const canvas = document.createElement('canvas');
      canvas.width = cols;
      canvas.height = rows;
      const tex = new THREE.CanvasTexture(canvas);
      tex.magFilter = THREE.LinearFilter;
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(manifest.mapWidth, manifest.mapHeight).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
      );
      mesh.position.set(manifest.mapWidth / 2, 2.6, -manifest.mapHeight / 2);
      mesh.renderOrder = 5;
      mesh.raycast = () => undefined;
      this.scene.add(mesh);
      this.fog = { mesh, canvas, tex, cols, rows, at: -1 };
    }
    const pl = this.sim.player;
    if (pl) this.camTarget.copy(mapToThree(pl.pos, manifest.mapHeight));
    else this.camTarget.set(manifest.mapWidth / 2, 0, -manifest.mapHeight / 2);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    this.bind();
    this.lastT = performance.now();
    this.loop();
  }

  private resize() {
    const w = this.host.clientWidth || 300;
    const h = this.host.clientHeight || 300;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ input

  private bind() {
    const el = this.renderer.domElement;
    el.addEventListener('contextmenu', this.onContext);
    el.addEventListener('pointerdown', this.onPointerDown);
    el.addEventListener('pointermove', this.onPointerMove);
    el.addEventListener('pointerup', this.onPointerUp);
    el.addEventListener('pointercancel', this.onPointerUp);
    el.addEventListener('pointerleave', this.onLeave);
    el.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
  }

  private onContext = (e: Event) => e.preventDefault();
  private onLeave = () => (this.pointer.inside = false);

  private onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.touches.size === 2) {
        const [a, b] = [...this.touches.values()];
        this.pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), start: this.camDist };
      }
      return; // a tap is handled on pointerup
    }
    const moveBtn = this.manifest.player.moveButton === 'left' ? 0 : 2;
    if (e.button === moveBtn) this.command(e.clientX, e.clientY);
    else if (e.button === 0) this.select(e.clientX, e.clientY);
  };

  private onPointerMove = (e: PointerEvent) => {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer = { x: e.clientX - r.left, y: e.clientY - r.top, inside: true };
    if (e.pointerType === 'touch' && this.touches.has(e.pointerId)) {
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pinch && this.touches.size === 2) {
        const [a, b] = [...this.touches.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        this.setZoom((this.pinch.start * this.pinch.dist) / Math.max(1, d));
      }
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    const wasPinch = this.pinch !== null;
    this.touches.delete(e.pointerId);
    if (this.touches.size < 2) this.pinch = null;
    if (!wasPinch && this.touches.size === 0) this.command(e.clientX, e.clientY);
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.setZoom(this.camDist * Math.exp(e.deltaY * 0.001));
  };

  private onKeyDown = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    const k = e.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k) && this.manifest.player.movement === 'keyboard') {
      this.keys.add(k);
      e.preventDefault();
    }
    if (k === ' ') {
      const pl = this.sim.player;
      if (pl) this.camTarget.copy(mapToThree(pl.pos, this.manifest.mapHeight));
      e.preventDefault();
    }
    if (k === 'h') this.sim.issue({ type: 'stop' });
  };

  private onKeyUp = (e: KeyboardEvent) => this.keys.delete(e.key.toLowerCase());

  private setZoom(d: number) {
    const p = this.manifest.player;
    this.camDist = Math.min(Math.max(d, Math.min(p.zoomMin, p.zoomMax)), Math.max(p.zoomMin, p.zoomMax));
  }

  private ray(clientX: number, clientY: number) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster;
  }

  private pick(clientX: number, clientY: number): { unitId?: string; entityId?: string; ground?: { x: number; y: number } } {
    const rc = this.ray(clientX, clientY);
    const objects: THREE.Object3D[] = [];
    this.units.forEach((u) => u.obj.visible && objects.push(u.obj));
    this.scene.children.forEach((c) => c.userData.entityId && objects.push(c));
    const hits = rc.intersectObjects(objects, true);
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object;
      while (o && !o.userData.unitId && !o.userData.entityId) o = o.parent;
      if (o?.userData.unitId) return { unitId: o.userData.unitId as string };
      if (o?.userData.entityId) return { entityId: o.userData.entityId as string };
    }
    const g = new THREE.Vector3();
    if (rc.ray.intersectPlane(this.ground, g)) return { ground: threeToMap(g, this.manifest.mapHeight) };
    return {};
  }

  private say(text: string) {
    this.notice = text;
    this.noticeAt = performance.now();
  }

  /** Move / attack / interact at a screen position (the configured move button or a tap). */
  command(clientX: number, clientY: number) {
    if (this.paused) return;
    const hit = this.pick(clientX, clientY);
    const pl = this.sim.player;
    if (!pl) return;
    this.vendor = null;
    if (hit.unitId) {
      const u = this.sim.unit(hit.unitId);
      if (u && u.team !== pl.team) {
        const err = this.sim.issue({ type: 'attack', targetId: u.id });
        if (err) this.say(err);
        return;
      }
    }
    if (hit.entityId) {
      const e = this.manifest.entities.find((x) => x.id === hit.entityId);
      if (e && INTERACTABLE.has(e.typeId)) {
        this.pendingInteract = e.id;
        const p = fromEngine(e.position, this.manifest.mapHeight);
        this.sim.issue({ type: 'move', x: p.x, y: p.y });
        return;
      }
      if (e) {
        const p = fromEngine(e.position, this.manifest.mapHeight);
        hit.ground = p;
      }
    }
    if (hit.ground) {
      this.pendingInteract = null;
      const err = this.sim.issue({ type: 'move', x: hit.ground.x, y: hit.ground.y });
      if (err) this.say(err);
      this.clickMarker.position.set(hit.ground.x, 0.06, hit.ground.y - this.manifest.mapHeight);
      (this.clickMarker.material as THREE.MeshBasicMaterial).opacity = err ? 0 : 1;
    }
  }

  private select(clientX: number, clientY: number) {
    const hit = this.pick(clientX, clientY);
    if (hit.unitId) this.selectedUnit = hit.unitId;
  }

  selectedUnit: string | null = null;

  buy(itemId: string) {
    if (!this.vendor) return;
    const err = this.sim.issue({ type: 'buy', vendorId: this.vendor.id, itemId });
    this.say(err ?? 'Bought!');
  }

  use(itemId: string) {
    const err = this.sim.issue({ type: 'use', itemId });
    if (err) this.say(err);
  }

  // ------------------------------------------------------------------ loop

  private loop = () => {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(0.25, (now - this.lastT) / 1000);
    this.lastT = now;
    if (!this.paused) {
      this.acc += dt * this.speed;
      const before = this.sim.log.length;
      let steps = 0;
      while (this.acc >= 0.05 && steps < 40) {
        this.keyboardMove();
        this.sim.step(0.05);
        this.acc -= 0.05;
        steps++;
        this.checkInteract();
      }
      if (this.sim.log.length > before) this.opts.onEvents(this.sim.log.slice(before));
    }
    this.syncUnits(dt);
    this.syncDrops();
    this.updateFog();
    this.updateCamera(dt);
    const m = this.clickMarker.material as THREE.MeshBasicMaterial;
    m.opacity = Math.max(0, m.opacity - dt * 2);
    this.renderer.render(this.scene, this.camera);
    this.frames++;
    if (now - this.fpsT > 1000) {
      this.fps = this.frames;
      this.frames = 0;
      this.fpsT = now;
    }
    if (now - this.hudT > 150) {
      this.hudT = now;
      this.opts.onHud(this.hud());
    }
    this.raf = requestAnimationFrame(this.loop);
  };

  private keyboardMove() {
    if (this.keys.size === 0 || this.manifest.player.movement !== 'keyboard') return;
    this.keyT -= 0.05;
    if (this.keyT > 0) return;
    this.keyT = 0.2;
    const pl = this.sim.player;
    if (!pl?.alive) return;
    let dx = 0;
    let dy = 0;
    if (this.keys.has('w') || this.keys.has('arrowup')) dy -= 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) dy += 1;
    if (this.keys.has('a') || this.keys.has('arrowleft')) dx -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) dx += 1;
    if (!dx && !dy) return;
    // relative to the camera yaw
    const yaw = THREE.MathUtils.degToRad(this.manifest.player.cameraYaw);
    const rx = dx * Math.cos(yaw) - dy * Math.sin(yaw);
    const ry = dx * Math.sin(yaw) + dy * Math.cos(yaw);
    const len = Math.hypot(rx, ry);
    this.sim.issue({ type: 'move', x: pl.pos.x + (rx / len) * 1.5, y: pl.pos.y + (ry / len) * 1.5 });
  }

  private checkInteract() {
    if (!this.pendingInteract) return;
    const pl = this.sim.player;
    const e = this.manifest.entities.find((x) => x.id === this.pendingInteract);
    if (!pl || !e) return;
    const p = fromEngine(e.position, this.manifest.mapHeight);
    const range = Number(propValue(e.props, 'interactionRange') ?? 2);
    if (Math.hypot(pl.pos.x - p.x, pl.pos.y - p.y) <= range) {
      this.pendingInteract = null;
      this.sim.issue({ type: 'stop' });
      const err = this.sim.issue({ type: 'interact', entityId: e.id });
      if (err) this.say(err);
      if (e.typeId === 'vendor') {
        const inv = (propValue(e.props, 'inventory') as string[] | undefined) ?? [];
        const mult = Number(propValue(e.props, 'priceMultiplier') ?? 1);
        this.vendor = {
          id: e.id,
          name: e.name,
          items: inv.map((id) => {
            const it = this.manifest.items.find((i) => i.id === id);
            const note = [it?.requiredLevel ? `level ${it.requiredLevel}` : '', it?.heal ? `+${it.heal} HP over ${it.healDuration} s` : '', it?.passive ? it.passive.replace(/-/g, ' ') : '']
              .filter(Boolean)
              .join(' · ');
            return { id, name: it?.name ?? id, price: Math.round((it?.price ?? 0) * mult), note };
          }),
        };
      }
    } else if (pl.state === 'idle') {
      this.pendingInteract = null;
      this.say('Cannot reach it.');
    }
  }

  private unitView(u: SimUnit): UnitView {
    let v = this.units.get(u.id);
    if (v) return v;
    const team = this.manifest.teams.find((t) => t.id === u.team)?.color;
    const typeId = UNIT_TYPE[u.kind] ?? 'custom';
    const obj = placeholderModel(typeId, u.radius, u.kind === 'minion' ? (team ?? '#adb5bd') : (UNIT_COLOR[u.kind] ?? '#999'), this.mats, team);
    if (u.kind === 'minion') obj.scale.setScalar(0.7);
    let ring: THREE.Mesh | undefined;
    if (u.kind === 'player') {
      const s = this.manifest.player.height / 1.8;
      obj.scale.set(s, s, s);
      // green ring = you; team-coloured ring = other heroes (bots)
      ring = new THREE.Mesh(new THREE.RingGeometry(u.radius + 0.1, u.radius + 0.25, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: u.id === this.sim.playerId ? '#40c057' : (team ?? '#ced4da') }));
      ring.position.y = 0.05;
      obj.add(ring);
    }
    if (u.kind === 'capture') {
      ring = new THREE.Mesh(new THREE.RingGeometry(u.radius + 0.2, u.radius + 0.5, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#f8f9fa' }));
      ring.position.y = 0.05;
      obj.add(ring);
    }
    obj.userData.unitId = u.id;
    obj.traverse((c) => (c.userData.unitId = u.id));
    const bar = new THREE.Group();
    const bg = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.16), new THREE.MeshBasicMaterial({ color: '#300', depthTest: false }));
    const fill = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.16), new THREE.MeshBasicMaterial({ color: u.id === this.sim.playerId ? '#51cf66' : team ?? '#fa5252', depthTest: false }));
    fill.position.z = 0.001;
    bg.renderOrder = 10;
    fill.renderOrder = 11;
    bar.add(bg, fill);
    const h = (obj.userData.height as number) ?? 2;
    bar.position.y = u.kind === 'player' ? this.manifest.player.height + 0.5 : h * obj.scale.y + 0.6;
    obj.add(bar);
    this.scene.add(obj);
    v = { obj, bar, fill, last: mapToThree(u.pos, this.manifest.mapHeight), ring };
    obj.position.copy(v.last);
    this.units.set(u.id, v);
    return v;
  }

  private syncUnits(dt: number) {
    const H = this.manifest.mapHeight;
    const me = this.sim.player;
    for (const u of this.sim.units) {
      const v = this.unitView(u);
      v.obj.visible = u.alive && (!me || this.sim.canSee(me.team, u));
      if (!v.obj.visible) continue;
      if (u.kind === 'capture' && v.ring) {
        const owner = this.manifest.teams.find((t) => t.id === u.team)?.color ?? '#f8f9fa';
        (v.ring.material as THREE.MeshBasicMaterial).color.set(owner);
      }
      const target = mapToThree(u.pos, H);
      const moved = target.distanceTo(v.obj.position);
      v.obj.position.lerp(target, Math.min(1, dt * 18));
      if (moved > 0.01) {
        const ang = Math.atan2(target.x - v.last.x, -(target.z - v.last.z));
        if (Number.isFinite(ang) && target.distanceTo(v.last) > 0.02) {
          v.obj.rotation.y = -ang;
          if (u.kind === 'player') this.facing = ang;
        }
      }
      v.last.copy(target);
      const frac = Math.max(0, Math.min(1, u.hp / u.maxHp));
      v.fill.scale.x = Math.max(0.001, frac);
      v.fill.position.x = -0.7 * (1 - frac);
      v.bar.visible = u.kind === 'player' || frac < 1 || u.id === this.selectedUnit;
      v.bar.quaternion.copy(v.obj.quaternion).invert().multiply(this.camera.quaternion);
    }
  }

  /** Gold on the ground: a coin pile with its amount in blue (your team's), red (enemy's) or white (anyone's). */
  private syncDrops() {
    const me = this.sim.player;
    const live = new Set<string>();
    for (const d of this.sim.drops) {
      live.add(d.id);
      const locked = !!d.ownerTeam && this.sim.time < d.lockedUntil;
      const color = !locked ? DROP_TEXT.anyone : me && d.ownerTeam === me.team ? DROP_TEXT.ally : DROP_TEXT.enemy;
      let v = this.drops.get(d.id);
      if (v && v.color !== color) {
        v.obj.remove(v.label);
        v.label.material.map?.dispose();
        v.label.material.dispose();
        v.label = textSprite(`${d.amount}g`, color);
        v.label.position.y = 1.2;
        v.obj.add(v.label);
        v.color = color;
      }
      if (!v) {
        const obj = new THREE.Group();
        const coins = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 0.25, 12), new THREE.MeshStandardMaterial({ color: '#fcc419', metalness: 0.6, roughness: 0.35 }));
        coins.position.y = 0.13;
        const label = textSprite(`${d.amount}g`, color);
        label.position.y = 1.2;
        obj.add(coins, label);
        obj.position.copy(mapToThree(d.pos, this.manifest.mapHeight));
        obj.userData.dropId = d.id;
        this.scene.add(obj);
        v = { obj, label, color };
        this.drops.set(d.id, v);
      }
      v.obj.visible = !me || this.sim.seesPoint(me.team, d.pos);
    }
    for (const [id, v] of this.drops) {
      if (live.has(id)) continue;
      this.scene.remove(v.obj);
      disposeObject(v.obj);
      this.drops.delete(id);
    }
  }

  private updateFog() {
    const f = this.fog;
    const me = this.sim.player;
    if (!f || !me) return;
    if (Math.abs(this.sim.time - f.at) < 0.4) return;
    f.at = this.sim.time;
    const g = f.canvas.getContext('2d');
    const sight = this.sim.sight;
    if (!g || !sight) return;
    const img = g.createImageData(f.cols, f.rows);
    for (let i = 3; i < img.data.length; i += 4) img.data[i] = 150;
    const cw = this.manifest.mapWidth / f.cols;
    const ch = this.manifest.mapHeight / f.rows;
    // only the cells inside some viewer's radius need a line-of-sight test
    for (const v of this.sim.visionSources(me.team)) {
      const c0 = Math.max(0, Math.floor((v.pos.x - v.radius) / cw));
      const c1 = Math.min(f.cols - 1, Math.floor((v.pos.x + v.radius) / cw));
      const r0 = Math.max(0, Math.floor((v.pos.y - v.radius) / ch));
      const r1 = Math.min(f.rows - 1, Math.floor((v.pos.y + v.radius) / ch));
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const i = (r * f.cols + c) * 4 + 3;
          if (img.data[i] === 0) continue;
          const p = { x: (c + 0.5) * cw, y: (r + 0.5) * ch };
          if (Math.hypot(p.x - v.pos.x, p.y - v.pos.y) <= v.radius && sight.clear(v.pos, p)) img.data[i] = 0;
        }
      }
    }
    g.putImageData(img, 0, 0);
    f.tex.needsUpdate = true;
  }

  private updateCamera(dt: number) {
    const p = this.manifest.player;
    const pl = this.sim.player;
    if (pl && (p.cameraFollow || p.cameraStyle === 'third-person')) {
      this.camTarget.lerp(mapToThree(pl.pos, this.manifest.mapHeight), Math.min(1, dt * 8));
    } else if (p.cameraEdgePan && this.pointer.inside) {
      const w = this.renderer.domElement.clientWidth;
      const h = this.renderer.domElement.clientHeight;
      const edge = 24;
      const speed = this.camDist * dt;
      const yaw = THREE.MathUtils.degToRad(p.cameraYaw);
      let dx = 0;
      let dz = 0;
      if (this.pointer.x < edge) dx -= 1;
      if (this.pointer.x > w - edge) dx += 1;
      if (this.pointer.y < edge) dz -= 1;
      if (this.pointer.y > h - edge) dz += 1;
      this.camTarget.x += (dx * Math.cos(yaw) - dz * Math.sin(yaw)) * speed;
      this.camTarget.z += (dx * Math.sin(yaw) + dz * Math.cos(yaw)) * speed;
    }
    let pitch = THREE.MathUtils.degToRad(p.cameraPitch);
    let yaw = THREE.MathUtils.degToRad(p.cameraYaw);
    if (p.cameraStyle === 'isometric') {
      pitch = THREE.MathUtils.degToRad(Math.min(p.cameraPitch, 40));
      yaw = THREE.MathUtils.degToRad(p.cameraYaw || 45);
    }
    if (p.cameraStyle === 'third-person') {
      yaw = this.facing;
      pitch = THREE.MathUtils.degToRad(Math.min(p.cameraPitch, 35));
    }
    const d = this.camDist;
    // camera sits "south" of the target (towards +z in Three) for yaw 0, looking north
    const offset = new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch) * d, Math.sin(pitch) * d, Math.cos(yaw) * Math.cos(pitch) * d);
    const lookAt = this.camTarget.clone().add(new THREE.Vector3(0, p.cameraStyle === 'third-person' ? p.height : 0, 0));
    this.camera.position.copy(lookAt).add(offset);
    this.camera.lookAt(lookAt);
    if (this.camera.fov !== p.cameraFov) {
      this.camera.fov = p.cameraFov;
      this.camera.updateProjectionMatrix();
    }
  }

  hud(): PlaytestHud {
    const pl = this.sim.player;
    const target = this.sim.unit(pl?.targetId ?? this.selectedUnit);
    const now = performance.now();
    return {
      time: this.sim.time,
      hp: pl?.hp ?? 0,
      maxHp: pl?.maxHp ?? 1,
      alive: !!pl?.alive,
      gold: pl?.gold ?? 0,
      xp: pl?.xp ?? 0,
      inventory: pl?.inventory.map((id) => this.manifest.items.find((i) => i.id === id)?.name ?? id) ?? [],
      usable: this.usable(),
      equipped: pl?.equipped.map((id) => this.manifest.items.find((i) => i.id === id)?.name ?? id) ?? [],
      level: pl ? this.sim.level(pl) : 1,
      shield: pl?.shield ?? 0,
      team: this.manifest.teams.find((t) => t.id === pl?.team)?.name ?? pl?.team ?? '',
      zones: pl?.zones.map((id) => this.manifest.zones.find((z) => z.id === id)?.name ?? id) ?? [],
      target: target ? { name: target.name, hp: Math.max(0, target.hp), maxHp: target.maxHp } : null,
      messages: this.sim.messages.filter((m) => this.sim.time - m.t < 6).map((m) => m.text),
      ended: this.sim.ended ? { winner: this.manifest.teams.find((t) => t.id === this.sim.ended!.winner)?.name ?? this.sim.ended.winner } : null,
      notice: this.notice && now - this.noticeAt < 3000 ? this.notice : null,
      vendor: this.vendor,
      fps: this.fps,
    };
  }

  private usable(): PlaytestHud['usable'] {
    const pl = this.sim.player;
    const out: PlaytestHud['usable'] = [];
    for (const id of pl?.inventory ?? []) {
      const it = this.manifest.items.find((i) => i.id === id);
      if (!it || it.heal <= 0) continue;
      const have = out.find((o) => o.id === id);
      if (have) have.count++;
      else out.push({ id, name: it.name, count: 1 });
    }
    return out;
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    const el = this.renderer.domElement;
    el.removeEventListener('contextmenu', this.onContext);
    el.removeEventListener('pointerdown', this.onPointerDown);
    el.removeEventListener('pointermove', this.onPointerMove);
    el.removeEventListener('pointerup', this.onPointerUp);
    el.removeEventListener('pointercancel', this.onPointerUp);
    el.removeEventListener('pointerleave', this.onLeave);
    el.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    disposeObject(this.scene);
    this.mats.dispose();
    this.renderer.dispose();
    el.remove();
  }
}

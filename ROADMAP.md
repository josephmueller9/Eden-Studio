# Roadmap

What is done, what is next, and what is planned. "Done" means implemented and covered by automated
tests (`TESTING.md`); anything not run somewhere is said so.

## Milestone 1 — first playable workflow (MASTER_SPEC §32–37)

### Done

**Phase 1 — Application foundation**
- Project creation and management, portable `.eden.json` files with assets, schema versioning and migrations.
- Responsive desktop and phone layouts (installable PWA), offline editing with a precaching service worker.
- Guided onboarding, one question at a time, adaptive questions, three guidance levels; recommended
  systems are only added when accepted (projects start empty).
- Autosave to IndexedDB, labelled undo/redo, named and automatic snapshots with partial restore.
- Development journey with dependency-aware guidance (explains missing prerequisites, never blocks
  unrelated work).

**Phase 2 — Map designer**
- Smart Map Import: color detection and classification in Lab space, blend and noise detection,
  connected regions, per-color meaning with teams, per-region corrections, confirmations instead of
  guesses, preview, editable geometry, original image kept as a toggleable overlay, optional smoothing
  and simplification, import record of every decision.
- Drawing (brush with width, pencil, rectangle, ellipse, polygon, fill), erasing, selection, move,
  resize, rotate, layers (visibility, lock), semantic categories, zoom and pan (mouse and touch),
  snapping, measurement, map size in meters.
- Entity placement from a palette or templates.
- Symmetry: exact 180° rotation and mirrors, guided ghosts (accept, dismiss, place elsewhere),
  automatic mode with linked counterparts, team and template mapping, deviation review.
- Blueprint, functional (walkable area, collisions, ranges) and 3D views.

**Phase 3 — Functional world designer**
- Player, monster, boss and minion spawns, lanes and patrol paths, zones (safe, restricted, custom…),
  structures, turrets, vendors, NPCs, chests, portals, interaction points, environment objects.
- Property panels from module definitions, reusable templates, instance overrides, range visualization.
- WHEN → IF → THEN rules with scopes and overrides, recipes, plain-language sentences, validation.
- HP, damage, aggro, leash, respawn; loot tables, XP, currencies, buffs, items.
- Validation, issue list, dependency tracking (what uses a template before deleting it).
- Configuration data is visibly separated from what runs: each property and rule block states which
  runtimes honor it; unsupported rules are marked unavailable.

**Phase 4 — Unity integration**
- Build manifest `eden-build` v1, engine-independent and JsonUtility-compatible.
- Unity package: scene generation from map geometry (ground, extruded walls with colliders, water,
  decoration), placeholder models, spawns, paths, zones, camera, sun; materials and meshes saved as
  assets; idempotent regeneration that keeps manual work; generation report.
- Ready-to-open Unity project export (zip) with automatic scene generation on first open.
- Live connection through the sync server: status, generate, play, stop, results in the studio.
- *Compiled against Unity reference assemblies; not yet run inside a Unity editor.*

**Phase 5 — First playable prototype**
- Controllable character (click-to-move or keyboard), configurable top-down/isometric/third-person
  camera, collision, navigation (grid in the browser; Unity NavMesh in Unity with grid fallback).
- Monsters with aggro, leash, reset and respawn; bosses; minion waves following lanes; turrets;
  HP and basic combat; executable world rules for the supported triggers, conditions and actions.
- Browser playtest from the studio; the same simulation ported to C# for Unity (verified identical).
- Isolated test arenas (navigation, monster camp, lane and minions) and the Art Direction Playground;
  supported shader styles (realistic, cel, flat), lighting, shadows, outlines, fog, saturation; a
  play-time visual settings panel in Unity.
- *Unity play mode not yet run inside a Unity editor.*

### Next

1. **Run the Unity verification** in `TESTING.md` (sections A–G) on a machine with Unity 2022.3 and
   fix whatever it finds (generation, NavMesh, shaders, HUD, live connection).
2. **Heroes of Eden map, after import** (import accepted 2026-12-10, see `TESTING.md`): the developer
   places player spawns and minion lanes (not drawn on the map), then generate and play it in Unity.
3. Test on physical phones (Android Chrome, iOS Safari) over the local network.

## Planned (later milestones)

Kept as extension points today; not implemented. Order follows the development journey.

- **Vision** (requested for Heroes of Eden): fog of war per team; brush (`grove` zones) hiding units
  from enemies outside it; capture points (lanterns) claimed by hits (configurable count, spells
  optionally ignored), taken back any number of times, giving their team vision around them. The
  `capture-point` entity type and its settings exist and import today; claiming and vision do not run
  in either playtest yet and are marked as planned.

- **Character and animation systems** (§20): character models, animation sets, controllers.
- **Combat and ability designer** (§21): abilities, damage types, status effects, cooldowns, targeting.
  (Journey stage 7, shown as planned in the studio.)
- **Items and progression** (§22, partial today): levels and stat growth, equipment, item effects
  (`item.consumed` trigger), shops beyond the basic vendor.
- **Art production** (§9 stage, §24–25): assigning models, textures and materials; the *rendered*
  map view (§12) with assigned art; contextual asset browser; Unity asset integration; centralized
  asset library with clear pricing, ownership and licensing (§3.14); never initiating purchases.
- **User interface and audio** (§23): HUD and menu designer, sounds and music.
- **Rule debugging** (§19): partly present (event log with rule explanations, "why did this unit act"
  in both playtests); planned: rule execution history views and outcome questions ("why did this item
  fail to drop?").
- **Remaining rule blocks**: `boss.phase`, `item.consumed`, `unit.teleport`; painterly and stylized
  PBR styles.
- **Game modes** sharing systems and characters (§3.11), multiple maps per mode.
- **Guided multiplayer infrastructure** (§3.10).
- **Optional AI mentor and editor** (§3.4): explanations and proposed changes with preview, diff and
  explicit approval; core editing never depends on it.
- **Extensibility** (§29): third-party modules as declarative data with sandboxed, reviewed code;
  no unrestricted plugin execution.
- **Native desktop app** packaging (today: installable PWA), accounts and cloud sync beyond a local
  sync server.
- **Complete project independence** (§3.18): exports with all source code and licensed assets needed
  to run without Eden Studio (today's Unity export already runs without Eden Studio, with placeholder art).

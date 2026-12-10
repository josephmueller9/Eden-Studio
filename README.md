# Eden Studio

A guided, low-code game development platform. You stay the creative authority: Eden Studio asks one
question at a time, recommends systems without adding them, turns your color-coded map into editable
game geometry, lets you place and configure spawns, monsters, minions, structures, paths, zones and
WHEN → IF → THEN world rules, and generates a playable Unity scene from it. It is not an AI game
generator, and it works offline, without AI, and without Unity until you want a Unity scene.

Heroes of Eden (an MMORPG/MOBA) is the first real project it is being built for, but nothing in Eden
Studio is specific to it.

**Status:** first development milestone (MASTER_SPEC §32–37). The studio, sync server and Unity bridge
are implemented and tested; the Unity side is compiled and its logic tested outside Unity, but has not
yet been run inside a Unity editor (no Unity in the development environment). See `TESTING.md` for the
acceptance matrix and the exact steps to finish that verification, and "Known limitations" below.

## Use it without installing anything

Open **https://josephmueller9.github.io/Eden-Studio/**

- **Phone**: open the link, then **Share › Add to Home Screen** (iPhone, Safari) or **⋮ › Add to Home
  screen / Install app** (Android, Chrome). It opens full screen from its icon like an app.
- **Computer**: open the link in Edge or Chrome and click **Install** (the icon at the right of the
  address bar, or **⋯ › Apps › Install Eden Studio**). It gets a desktop icon and a Start menu entry.

After the first visit it works offline. Projects stay on each device (export and import them as files
to move them). The hosted copy has no sync server: for syncing between devices and the live Unity
connection, run it from your computer as below. The site is published from this repository with
`npm run deploy:pages` (it replaces the `gh-pages` branch with the built studio).

## Quick start

Requirements: Node.js 22 or newer, npm.

```bash
npm install
npm run build        # core, studio, sync server
npm start            # serves the studio and the sync server on port 8787
```

`npm start` prints the address, an access token and one-tap connect links, for example:

```
Eden sync server 0.1.0 on port 8787
Access token: k3j…
  Studio: http://localhost:8787/#/connect/k3j…
  Studio: http://192.168.1.20:8787/#/connect/k3j…
```

Open the link in a browser. For development with hot reload: `npm run dev` (studio only, on
http://localhost:5173; the sync server is optional).

### Desktop

Open the studio address in Chrome, Edge, Firefox or Safari. Use the browser's **Install** button to
install it as an app. Projects are stored in the browser on this computer.

### Phone or tablet

Run `npm start` on your computer and open the printed `http://<your computer's address>:8787/#/connect/…`
link on the phone (same Wi-Fi). The phone gets its own copy of each project and syncs through your
computer; **Add to Home Screen** installs it. The phone layout has a bottom navigation, a full-screen
map with a tool bar, an inspector sheet, touch drawing, pinch zoom and pan. After the first visit the
studio also opens and edits offline; sync when you are back on the network.

The sync server is meant for your own trusted network. Keep the token private; anyone with it can read
and change your synced projects.

### Unity

Two ways, both described on the studio's **Unity** page:

- **Download a ready-to-open Unity project (.zip)**: works offline, no server. Unzip, add the folder in
  Unity Hub (Unity 2022.3 LTS recommended; 2021.3 or newer), open it: the scenes are generated on first
  open. Press Play.
- **Live connection**: `npm start`, then in Unity **Eden Studio › Open Eden Studio Window**, paste the
  connect link, **Use**. The studio's Unity page then shows "Unity connected" and can generate, play
  and stop. You can keep editing while Unity is closed; commands wait until it connects.

To add the bridge to an existing Unity project, copy `unity/com.edenstudio.bridge` into its `Packages`
folder. Package documentation: `unity/com.edenstudio.bridge/README.md`.

To check the whole Unity side on a computer with Unity installed, run `npm run unity:verify`: it writes
the example as a Unity project, runs the bridge's tests in Unity, generates and regenerates the scenes,
runs the game on the Unity NavMesh and in play mode, checks the live connection to a sync server, builds a
standalone player and runs it on its own, and prints a pass/fail summary (`TESTING.md`).

## What you can do today

1. **Define the game**: adaptive guided questions (genre, players, teams, perspective, platforms,
   objective, symmetry, movement, camera…), three guidance levels, recommendations you accept or decline.
2. **Player experience**: click-to-move or keyboard, camera style, pitch, distance, zoom, edge pan,
   character size and speed.
3. **Early art direction**: realistic, cel-shaded or flat style, palette, sun, ambient light, shadows,
   outlines, fog, saturation, compared live in an art direction playground.
4. **Map designer**: Smart Map Import of color-coded images (color meanings, team assignment,
   per-region corrections, noise and blend confirmation, preview, source image kept as overlay), brush,
   pencil, eraser, fill, rectangle, ellipse, polygon, select/move/resize/rotate, layers, categories,
   snapping, measuring, blueprint/functional/3D views, and exact symmetry (180° rotation, mirror X/Y) in
   guided (suggested ghosts you accept, dismiss or place elsewhere) or automatic mode.
5. **World population**: player spawns, monster and boss camps, minion spawners with lanes, turrets,
   structures, vendors, NPCs, chests, portals, interaction points, environment objects, zones (safe,
   restricted, …), with property panels, ranges on the map, reusable templates and per-instance overrides.
6. **World rules**: WHEN → IF → THEN rules from recipes or from scratch, scoped to project, mode, map,
   zone or entity, with plain-language sentences, overrides, validation, and clear marks on rules that
   cannot execute yet.
7. **Items and progression data**: currencies, items, loot tables, buffs.
8. **Playtest** in the browser with the same data Unity uses, or in Unity.
9. **Safety**: undo/redo, autosave, named and automatic snapshots with partial restore, portable
   `.eden.json` export/import, sync with conflict decisions, an issue list that says where and how to
   fix each problem.

Try `examples/projects/moba-example.eden.json` (Home › Import project file): a complete project made
from the representative test map `examples/maps/moba-clean.png`. It is not the Heroes of Eden map.

## Repository

| Path | Contents |
| --- | --- |
| `apps/studio` | Eden Studio web app (React + Vite, offline PWA) |
| `packages/core` | game-design logic shared by everything (schema, import, symmetry, rules, manifest, simulation) |
| `packages/sync-server` | optional sync server and Unity relay |
| `unity/com.edenstudio.bridge` | Unity package (scene generation, runtime, editor window, tests) |
| `examples/` | test maps and the example project |
| `tools/` | Unity checks, `.meta` generator, test map and example generators |

Commands: `npm run typecheck`, `npm test`, `npm run test:e2e`, `npm run unity:check`,
`npm run unity:meta`, `npm run maps:generate`, `node tools/generate-example-project.mjs`.

## Documentation

- `MASTER_SPEC.md`: the full product specification and milestone goal.
- `PRODUCT_CONSTITUTION.md`: the permanent product rules (Part I of the spec, kept identical by a test).
- `CLAUDE.md`: instructions for development agents.
- `ARCHITECTURE.md`: how it is built.
- `TESTING.md`: how to test, the acceptance matrix, and the Unity verification steps.
- `ROADMAP.md`: done and planned.
- `DEVELOPMENT_LOG.md`: decisions, completed work, blockers.

## Known limitations

- **Unity not yet run.** The bridge compiles against Unity's reference assemblies, its simulation
  matches the studio's exactly, and its EditMode tests are written, but generation, NavMesh baking,
  shaders, play mode and the live connection have not run inside a Unity editor. On a computer with
  Unity: `npm run unity:verify` (details in `TESTING.md`).
- **Real map not yet tested.** Acceptance uses representative test maps; the Heroes of Eden map has
  not been supplied.
- **Not executable yet** (kept as data and shown as unavailable): the `boss.phase` and
  `item.consumed` triggers, the `unit.teleport` action, `custom` entity types, and the painterly and
  stylized PBR styles. XP is counted but there are no levels yet.
- **Planned stages**: combat and abilities, art production (models, animation), user interface and
  audio, AI mentor (optional by design), multiplayer infrastructure, asset library. See `ROADMAP.md`.
- **Placeholders**: Unity scenes use primitive placeholder models until you add your own.
- **Sync** is for one developer's devices on a trusted network (token auth, plain HTTP); there are no
  user accounts.
- The Unity HUD uses Unity's legacy input manager and IMGUI (both on by default in new projects).

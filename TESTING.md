# Testing

Everything below runs without Unity, except the section "Verification that needs a Unity editor".
Latest results are recorded at the end of `DEVELOPMENT_LOG.md` for each milestone.

## How to run

```bash
npm install
npm run typecheck          # TypeScript: core, sync server, studio
npm test                   # unit and integration tests (Vitest)
npm run test:e2e           # builds everything, then runs the browser tests (Playwright, Chromium)
npm run unity:check        # Unity bridge: C# simulation parity + compile against Unity assemblies
npm run unity:verify       # on a computer with Unity: the whole Unity side, inside Unity (see below)
```

`npm run unity:check` needs the .NET SDK 8 or newer (`dotnet`; the parity runner targets `net8.0` and
rolls forward to a newer runtime) and network access to `api.nuget.org` the first
time (it downloads Unity reference assemblies from the `unity3d.sdk` NuGet package and NUnit into
`tools/.unity-check/`, which is git-ignored). `--sim-only` runs only the parity replay; `--compile-only`
only compiles.

`npm run test:e2e` starts two servers itself: the built studio on `http://localhost:4173` and the sync
server on `http://127.0.0.1:8799` (data in `.eden-data/e2e`, token `e2e-sync-token`), which also serves
the studio as a second "device". Playwright needs Chromium (`npx playwright install chromium` on a new
machine).

## What is tested

### Unit and integration (`npm test`, Vitest)

| File | Covers |
| --- | --- |
| `packages/core/test/foundation.test.ts` | projects start empty; one adaptive question at a time; systems only recommended; prerequisites explain instead of block; dependents listed before deleting; undo/redo; portable round trip with binary assets; newer schema refused untouched; three-way merge and conflicts (incl. delete versus edit) |
| `packages/core/test/geometry.test.ts` | boolean operations, offsets, areas, holes |
| `packages/core/test/heroes-acceptance.test.ts` | **developer acceptance** on the real Heroes of Eden map with the developer's answers (skipped when `examples/maps/private/heroes-of-eden.png` is absent; the image is not published): crop excludes the legend, every color has a meaning, corner arcs and the striped DRAGON emblem corrected by region, camps told apart from turrets by the ground around them, every question answered; 13 + 13 turrets, 12 camps, 12 lanterns, 4 entrances, 2 bosses at MAGISTER and DRAGON (within 2 m), 180° symmetry within 4 m (hand-drawn), > 97 % of the map covered |
| `packages/core/test/import-drawings.test.ts` | boundary lines split between areas with no gap (and a gap without that answer), a color merged as detail, region answers override colors, an emblem in several pieces becomes one objective with ground under it, its label asked about, a ring around a turret asked about (a wide area is not), crop suggested for a page with a legend and not for full-image maps, crops clamped, the page-style test map: 4 turrets, 1 objective, 2 walls, > 99.5 % ground, reference placement |
| `packages/core/test/import.test.ts` | tracing (holes, diagonals), color clusters and regions, every unassigned color asked, proportions preserved, entity marks to centroids, suggestions never applied, both representative MOBA maps: 6 + 6 turrets mirrored within 1 m, 4 camps, 2 spawns, wall area within 10 %, ground continues under markers |
| `packages/core/test/edit.test.ts` | paint/merge/paint-over, erase, fill, zones, hit testing and transforms, guided ghosts change nothing until accepted, overrides and deviation reports, automatic mode, mirrored paint/erase/paths, off mode |
| `packages/core/test/symmetry.test.ts` | exact 180° rotation and mirrors (involutions), facing, area and orientation, ghosts, center elements, deviation review, automatic re-sync |
| `packages/core/test/rules.test.ts` | rule scopes and overrides, descriptions, validation, runtime support |
| `packages/core/test/build.test.ts` | build manifest: coordinates, winding, walkable area, JsonUtility compatibility, stable hashes |
| `packages/core/test/sim.test.ts` | movement around walls, unreachable targets, monsters (aggro, leash, reset, respawn), minions, turrets, rules, loot, buffs |
| `packages/core/test/playground.test.ts` | isolated test arenas are deterministic and playable |
| `packages/core/test/example.test.ts` | the example project imports, validates, builds without warnings, and plays (nobody inside walls, minions march, rules fire); every monster camp is reachable and the nearest one is fought and defeated |
| `packages/core/test/reach.test.ts` | reachability: a warning (also in the Unity pre-check) when a monster, vendor, NPC, chest or portal cannot be walked to from any player spawn; a gap wider than the character connects, a narrower one does not; attacking an unreachable unit explains why instead of standing still |
| `packages/core/test/unityProject.test.ts` | the Unity project layout shared by the studio's zip and `unity:verify`: file names like the bridge's `EdenUnity`, the whole bridge package with `.meta` files (no hidden, `~`, `bin`, `obj`), manifests, auto-generation list, package manifest, editor version |
| `tools/test/unity-verify.test.ts` | the `unity:verify` driver with a stand-in for the Unity executable (not Unity itself): options, Unity Hub discovery and version preference, arguments for `-runTests` and `-executeMethod`, NUnit result parsing, log diagnosis (license, compile errors), exit codes 0/1/3 and the summary; the live-connection setup against the real sync server (a stand-in Unity speaks the bridge protocol: heartbeat, manifest download, result) and its failure when Unity never connects; the live edit staying on the same walkable ground; the built player's self-check (stand-in player) |
| `packages/core/test/docs.test.ts` | `PRODUCT_CONSTITUTION.md` equals Part I of `MASTER_SPEC.md`; required documents exist |
| `packages/sync-server/test/server.test.ts` | token auth, revisions and 409 on stale writes, invalid documents, concurrent writers (exactly one wins), assets, manifests, Unity command relay and status, static serving with path-traversal protection, CORS |

### Browser end to end (`npm run test:e2e`, Playwright)

| Spec | Covers |
| --- | --- |
| `journey.spec.ts` | guided MOBA setup, Smart Map Import of the clean test map with color meanings, entity property override, saving a template, lane path and minion spawner, a rule from a recipe, browser playtest: walking, walls, monsters, minions |
| `importCorrections.spec.ts` | hand-drawn map: every color must be decided, a single region corrected by hand, noise confirmed, layout preserved, every decision recorded |
| `importDrawing.spec.ts` | a disabled Next says what is left to answer; color finder (picking a color leaves no other hue on the preview, rings the 4 turret dots, "Show all colors" ends it); box selection of several regions given one meaning (an emblem's pieces and label); map drawn on a page (`moba-page.png`): "use only the framed map?" asked and answered, boundary lines and details chosen per color, label-in-emblem and turret-ring questions answered in batches, 4 turrets, 1 objective, 2 walls, the legend left out, the stored image placed to line up |
| `mapEditing.spec.ts` | brush, rectangle, guided 180° ghost accepted and overridden, entities with team mapping, move with resync suggestion, resize, erase, undo/redo, close and reopen without loss |
| `mobile.spec.ts` (Pixel 7) | phone layout, bottom navigation, guided setup, touch drawing, pinch zoom, pan, inspector sheet, undo |
| `offline.spec.ts` | the studio reloads, opens the map designer and saves edits with the network off |
| `sync.spec.ts` | two devices: one-tap connect link, copy project, merge, conflict choice, safety snapshot, offline edit kept and sent later |
| `visual.spec.ts` | art playground: style, palette, lighting, shadows, outlines change the rendered pixels, persist, and reach the Unity manifest |
| `unity.spec.ts` | Unity project zip (bridge package identical to the repository incl. `.meta`, manifests, auto-generation list, test framework); live connection with a stand-in for the Unity bridge: commands wait while Unity is away, are delivered on reconnect, the studio syncs before generating, stable ids, results and report shown |
| `teamGame.spec.ts` | team-game test scene: 3 heroes per team with bots, dropped gold label colours, fog of war, claiming a lantern, the Match rules tab |
| `example.spec.ts` | the example project imports through the home page, builds for Unity without warnings, and plays in the browser |

### Unity bridge without Unity (`npm run unity:check`)

1. Builds the core and generates manifests for scripted scenarios (every test arena, a wall with a
   gap, a lane with minions, a monster camp with bounty/loot/buff/timed rules, the full example map,
   and a 120 s team match played by bots only: gold drops, kill credit, boss arenas, lanterns, fog of war)
   and checks them for JsonUtility compatibility.
2. Replays each scenario in the TypeScript simulation and in the C# port shipped in the package
   (`Runtime/Core`) and compares every unit (position within 2 cm, HP, state, gold, XP, items) at every
   snapshot and every log event, plus the RNG sequence. Also checks that no unit is ever inside a wall
   or water footprint, that the player crosses the gap and not the wall, that minions spawn and fight,
   that monsters die and rules fire.
3. Compiles `Runtime`, `Editor` and the EditMode tests against Unity reference assemblies
   (UnityEngine/UnityEditor from `unity3d.sdk` 2021.1, NUnit 3.5), with warnings shown.
4. Checks every component class lives in a file of the same name (Unity requirement), every package
   file has a `.meta` file, and no `??` or `?.` follows a call that returns a Unity object
   (`GetComponent`, `AddComponent`, `Shader.Find`, …): Unity's missing or destroyed objects are "fake
   nulls" that only `==` sees, the defect the first run inside Unity found.
5. Runs the gameplay smoke test that `EdenVerify` runs inside Unity (`Runtime/Core/SmokeTest.cs`) on
   every scenario map with the grid navigator: the character walks to a safe reachable point, nobody
   enters a wall or water, minions spawn and walk their lanes, and an attacked monster takes damage.
   In Unity the same code runs on the Unity NavMesh.

## Latest full run

2026-12-10, at the commit after ce1434f (no code changes since): `npm run typecheck` passed, `npm test` 127 of 127 in 20 files,
`npm run test:e2e` 15 of 15 (smart map import with corrections and drawn maps, map editing with guided
180° symmetry, guided setup, example project play, offline, two-device sync, team game, painterly look,
Unity export, live Unity connection, visual settings, phone layout), `npm run unity:check` passed
(C# compiles, parity, `.meta` files). Still open, needing the developer's own devices: steps D, E and the
hands-on part of G in Unity, and a real-phone test (see `DEVELOPMENT_LOG.md`, last entry).

## Acceptance criteria (MASTER_SPEC §37)

Status terms: **Verified** = an automated test in this repository exercises it end to end.
**Verified without Unity** = everything Eden Studio does for it is tested, and the Unity side is
compiled and its logic tested outside Unity, but it has not been run inside a Unity editor (see below).
**Verified in Unity** = additionally passes `npm run unity:verify` inside a real Unity editor (2022.3.62f3
on Windows 11, 2026-12-10: EditMode tests 6 of 6, checks 26 of 26; the full table is in `DEVELOPMENT_LOG.md`).
The developer's real Heroes of Eden map has not been supplied: all map tests use the representative test
maps in `examples/maps`, and nothing here claims validation against the real map.

| # | Criterion | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Open Eden Studio on desktop or mobile | Verified (desktop and emulated phone) | all specs (1440×900); `mobile.spec` (Pixel 7). A physical phone uses the sync server's network link (README) and was not available here. |
| 2 | Create a project through guided questions | Verified | `journey`, `mobile`, `foundation.test` |
| 3 | Import a color-coded map | Verified, including the developer's Heroes of Eden map (`heroes-acceptance.test`) | `journey` (clean map), `importCorrections` (hand-drawn), `importDrawing` (map on a page with legend, boundary lines, emblem), `import.test`, `import-drawings.test` |
| 4 | Assign meaning to colors | Verified | `journey`, `importCorrections` |
| 5 | Correct ambiguous regions | Verified (test maps and the Heroes of Eden map) | `heroes-acceptance`, `importCorrections`, `importDrawing`, `import.test`, `import-drawings.test` |
| 6 | Continue editing the imported map | Verified | `journey` (template, lane, spawner on the imported map), `example.spec` |
| 7 | Draw, erase, move and resize | Verified | `mapEditing`, `mobile`, `edit.test` |
| 8 | Place structures and spawn points | Verified | `mapEditing`, `journey`, `unity.spec` |
| 9 | Exact 180° rotational guidance | Verified | `mapEditing` (exact counterpart coordinates), `symmetry.test`, `edit.test` |
| 10 | Accept or override suggested placements | Verified | `mapEditing` (accept, place elsewhere, resync), `edit.test` |
| 11 | Configure entity properties, paths and basic rules | Verified | `journey`, `rules.test`, `sim.test` |
| 12 | Save, close and reopen without loss | Verified | `mapEditing` step 8, `offline`, `visual`, portable round trip in `foundation.test` |
| 13 | Edit while Unity is disconnected | Verified | `unity.spec` (live test edits while Unity is away), `offline` |
| 14 | Reconnect and synchronize safely | Verified, including in Unity | `sync.spec`, `server.test`, `unity.spec`; `unity:verify` checks the real bridge in Unity: a command that waited while Unity was closed runs on connect and the scene shows the newest revision (passed in Unity 2022.3.62f3 at edaa176: live connection 2 of 2) |
| 15 | Generate a functional Unity scene | Verified in Unity | `unity.spec` (export), compile check; `unity:verify`: generate, map root, unique ids, meshes/colliders, game controller, camera/HUD, light, shaders, saved scene reopens, build settings |
| 16 | Walk with a controllable character | Verified in Unity (by command; keyboard/mouse by hand not yet) | C# simulation parity (6458 checks), browser playtest in `journey`/`example.spec`; `unity:verify`: character walks on the NavMesh and in play mode after a click command, camera follows. Step D by hand not yet done |
| 17 | Wall collision and navigation | Verified in Unity | parity footprint checks, `sim.test`, `journey`; `NavMeshPathGoesThroughTheGapNotTheWall`, `SimulationOnUnityNavMeshReachesTheTargetWithoutEnteringWalls` pass; play-mode collision check 0 of 9964 positions inside walls or water |
| 18 | Monster and minion behavior | Verified in Unity | parity scenarios, `sim.test`, `journey`, `example.spec`; `MinionsAndMonstersBehaveOnUnityNavMesh` passes; `unity:verify`: minions walk their lanes, a monster camp fights back and is defeated |
| 19 | Change visual settings in a test environment | Verified in the studio and in Unity (by script; V panel by hand not yet) | `visual.spec` (art playground); `unity:verify`: sun intensity and shadows apply live in play mode. The V panel (step D.5) not yet used by hand |
| 20 | Modify and regenerate without duplicates | Verified in Unity | stable ids across regenerations in `unity.spec`; `RegenerationIsIdempotent` and `RegenerationPreservesManualWork` pass; `unity:verify` regenerates with 0 created/updated/removed and the same object count. The next `unity:verify` also makes step E's edits by script in a copy of the scene (turret moved, your cube under Entities, your material on a wall, saved), changes the blueprint (a monster camp moves, the vendor is deleted) and regenerates from the saved file: expects 1 updated, 1 removed, your turret, cube and material kept, each id once, then a second regeneration with nothing to do (written, not yet run in Unity). Step E by hand not yet done |
| 21 | Open the generated Unity project independently | Verified in Unity | zip contents in `unity.spec`; `unity:verify` opens the same files in Unity with no Eden Studio running and enters play mode; `--build` builds a standalone Windows player in Unity 2022.3 and Unity 6, and the player starts and runs the game on its own (launched by hand for 20 s, no errors). `unity:verify -- --build` also runs the player's self-check (`EdenPlayerCheck`: walk, collision, minions) with the sync server stopped: 6 of 6 in Unity 2022.3.62f3 at edaa176. Playing it by hand (step G) not yet done |

## Verification that needs a Unity editor

**Status (2026-12-10):** `npm run unity:verify` **passed** on the developer's Windows 11 computer with
Unity 2022.3.62f3 and with Unity 6000.6.12f1, both with `--build` (EditMode tests 6 of 6, checks 27 of
27 in each, standalone Windows player built). The Unity 6 player was started on its own and ran the game
for 20 s with no errors in its log. The first run found two package defects (a `?? AddComponent` that
never added components in the editor, and `Destroy` called in edit mode), both fixed; see
`DEVELOPMENT_LOG.md`. Since then `unity:verify` also checks the live connection (F) and runs the built
player's self-check (G) automatically; that has not run in Unity yet. Still to do by a person: steps D
(play it yourself), E (regenerate after manual edits) and the hands-on part of G (play the built player).

### Quick path: one command (covers B, C, E, F and G)

On a computer with Unity 2022.3 LTS (or Unity 6) installed through Unity Hub and a license activated
(sign in to Unity Hub; Personal is free), Node 22 and this repository:

```bash
npm install
npm run unity:verify                       # finds Unity in Unity Hub's install folders
npm run unity:verify -- --unity "<path>"   # or name the editor (Unity.app on macOS, Unity.exe on Windows)
npm run unity:verify -- --skip-build --skip-live   # faster: no standalone player, no live connection
```

It writes `tools/.unity-verify/moba-example-Unity` from `examples/projects/moba-example.eden.json`
(`--project <file.eden.json>` for your own project; the files are identical to the studio's zip). Then,
while Unity is still closed, it starts an Eden sync server on `127.0.0.1` (the server `npm start` runs),
syncs the project to it, moves one monster camp a few meters within its walkable area (revision 2) and
presses "Generate" for the first map: the command waits for Unity, as in step F. Then it runs Unity twice
in batch mode:

1. **EditMode tests** (`-runTests`): the 6 tests listed in C. Results: `tools/.unity-verify/editmode-results.xml`.
2. **`EdenStudio.Editor.EdenVerify.Run`** (`-executeMethod`; also the menu item **Eden Studio › Verify
   Project**), per scene in `eden-autogenerate.json`:
   - generates the scene; checks one map root, unique stable ids, every entity generated exactly once,
     every mesh present and every collider mesh with a collider, the Eden Game with the right manifest,
     camera rig, HUD, sun light, and every material with a working shader;
   - regenerates and requires 0 created, 0 updated, 0 removed and the same object count; reopens the
     saved scene; checks it is in the build settings;
   - builds the Unity NavMesh from the map and runs the gameplay simulation on it for 60 s: the character
     walks to a reachable point away from enemy turrets, no unit is ever inside a wall or water, minions
     spawn and walk their lanes, and a monster attacked by the character takes damage;
   - builds a standalone player of all scenes (unless `--skip-build`);
   - **live connection** (unless `--skip-live`): connects the bridge to the sync server for this run only
     (your saved Eden Studio connection is not changed, and in batch mode the saved one is never used);
     the waiting generate command must run, its result must reach the server, and the scene must then
     show revision 2 with the moved camp at its new position and no duplicated object;
   - enters **play mode** in the first scene (at 4× speed): the game starts on the Unity NavMesh, a click
     command walks the character, the HUD's collision check counts positions with 0 inside walls, every
     living unit has a visible object, the camera follows the character, and changing the sun intensity
     and shadows applies live.

3. **The built player on its own** (step G): with Unity closed and the sync server stopped, the player
   starts with `-batchmode -nographics -edenPlayerCheck <file>` (`EdenPlayerCheck`, which does nothing
   without that argument): the game starts on the Unity NavMesh, the character walks to a reachable
   point, the collision check counts 0 positions inside walls or water, minions spawn; it writes
   `player-check.json` and quits.

The driver also asks the sync server whether Unity connected and whether the waiting command was
delivered and reported done. It prints a table and writes `tools/.unity-verify/unity-verify-summary.md`
(plus `verify.json`, `player-check.json`, `editmode.log`, `verify.log`, `player.log`). Exit code 0 only when every test and check passed; 1 when something
failed; 3 when Unity was not found (the project is still written). Common log problems (no license,
compile errors, packages not resolved) are explained in the summary.

Please paste the summary into `DEVELOPMENT_LOG.md` and update the acceptance table above. Step D
(playing the game yourself: keyboard, mouse, the V panel) still needs a person, as does connecting Unity
to a studio on another computer (Unity allows plain `http://` only to `localhost`; for another computer
set **Project Settings › Player › Allow downloads over HTTP** to "Allowed in development builds").

### Step by step

### A. Prepare

1. Install Unity Hub and Unity **2022.3 LTS** (the export targets 2022.3.62f3, the version verified; any 2022.3 or newer
   works, Unity offers to open with your installed version). Built-in render pipeline (the default
   "3D" template pipeline).
2. Get the studio running (README: `npm install && npm run build && npm start`, then open the printed
   address), or use any build of the studio.
3. Home › **Import project file** › `examples/projects/moba-example.eden.json` (or use your own map).

### B. Generate and open the project (criteria 15, 21)

1. Open the project › **Unity** › **Download Unity project (.zip)**. Unzip it.
2. Unity Hub › **Add** › choose the unzipped folder › open it.
3. Expected: Unity imports without compile errors (Console), then generates
   `Assets/EdenStudio/Scenes/twin-lanes-<id>.unity` and opens it. The Console shows the generation
   report; `Library/EdenStudio/last-generation.json` has `created` > 0.
4. Expected hierarchy: `Eden Map: Twin lanes` with `Terrain` (Ground, walls, water), `Entities`
   (12 turrets, 4 monster camps, 2 spawns, 2 minion spawners, vendor), `Paths` (2 lanes), `Game`
   (Sun, Eden Camera, Eden Game).

### C. Automated EditMode tests (criteria 15, 17, 18, 20)

1. **Window › General › Test Runner › EditMode › Run All.**
2. Expected: the 6 tests in `EdenStudio.Editor.Tests` pass: `ManifestReadsWithJsonUtility`,
   `RegenerationIsIdempotent`, `RegenerationPreservesManualWork`,
   `NavMeshPathGoesThroughTheGapNotTheWall`, `SimulationOnUnityNavMeshReachesTheTargetWithoutEnteringWalls`,
   `MinionsAndMonstersBehaveOnUnityNavMesh`.

### D. Play (criteria 16, 17, 18, 19)

1. Press **Play**. Expected: the top-left status says `Navigation: Unity NavMesh` (or explains why
   it fell back to the grid).
2. Right-click the ground (the example uses right-click to move; left-click selects): the character
   walks there around walls. Right-click inside a wall: the character goes to the nearest reachable
   point. Q/E rotate the camera, mouse wheel zooms, Space recenters.
3. Expected in the HUD: `Collision check: OK (N unit positions, none inside walls or water)`, with N
   growing over time.
4. After 5 s the message "Minions have spawned. Push the mid lane!" appears; blue and red minions walk
   the lane and fight each other and turrets. Walk near a monster camp: it attacks, follows you to its
   leash range, then returns and heals. Kill one (right-click it): gold and XP rise (bounty rule), the
   log (L) explains each rule that fired; it respawns after its respawn time.
5. Press **V**: change style (realistic/cel/flat), sun, fog, saturation, outlines; the scene changes
   live. Stop play: the saved materials are unchanged (play-time changes never modify assets).

### E. Regenerate without duplicates (criterion 20)

1. In the scene, move one turret, add your own cube under `Entities`, and give one wall a material
   of your own.
2. In Eden Studio, move a monster camp and delete one tree or spawner, export the zip again, and copy
   its `Assets/EdenStudio/Data/*.eden-build.json` over the old one (or use the live connection, F).
3. **Eden Studio › Generate Scenes From Data.** Expected report: the moved camp `updated`, the
   deleted element `removed`, the moved turret `kept where you moved them`, your cube untouched, your
   material kept, nothing duplicated (each stable id appears once; run it again: `0 created`).

### F. Live connection (criteria 13, 14)

1. `npm start` in the repository; note the connect link it prints.
2. Unity: **Eden Studio › Open Eden Studio Window**, paste the link, **Use**. Studio › **Unity**: the
   status shows "Unity connected" with your Unity version.
3. Quit Unity, edit the map in the studio, press **Generate** (the command waits), start Unity again:
   the waiting command runs on connect and the scene updates to the newest synced revision.

### G. Independence (criterion 21)

Stop the sync server and close Eden Studio. Open the Unity project and press Play, or
**File › Build And Run**: the scene works with no Eden Studio running (meshes, materials and manifests
are assets in the project).

Please record the Unity version, the results of C–G, and any Console errors in `DEVELOPMENT_LOG.md`.

- 2026-12-10: typecheck clean; vitest 124/124; e2e 14/14; unity:check passed (brush-tree parity included). Unity runtime team-game display compiles but is not yet checked inside Unity (needs the developer's PC).
- 2026-12-10 (painterly): typecheck clean; vitest 127/127 (new `painterly.test.ts`); e2e 15/15 (new `painterly.spec.ts`; `visual.spec.ts` now checks "Stylized PBR" as the planned style); unity:check passed. The two new Unity shaders still need compiling in a real Unity editor.

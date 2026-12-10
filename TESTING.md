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
```

`npm run unity:check` needs the .NET SDK 8 (`dotnet`) and network access to `api.nuget.org` the first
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
| `packages/core/test/import.test.ts` | tracing (holes, diagonals), color clusters and regions, every unassigned color asked, proportions preserved, entity marks to centroids, suggestions never applied, both representative MOBA maps: 6 + 6 turrets mirrored within 1 m, 4 camps, 2 spawns, wall area within 10 %, ground continues under markers |
| `packages/core/test/edit.test.ts` | paint/merge/paint-over, erase, fill, zones, hit testing and transforms, guided ghosts change nothing until accepted, overrides and deviation reports, automatic mode, mirrored paint/erase/paths, off mode |
| `packages/core/test/symmetry.test.ts` | exact 180° rotation and mirrors (involutions), facing, area and orientation, ghosts, center elements, deviation review, automatic re-sync |
| `packages/core/test/rules.test.ts` | rule scopes and overrides, descriptions, validation, runtime support |
| `packages/core/test/build.test.ts` | build manifest: coordinates, winding, walkable area, JsonUtility compatibility, stable hashes |
| `packages/core/test/sim.test.ts` | movement around walls, unreachable targets, monsters (aggro, leash, reset, respawn), minions, turrets, rules, loot, buffs |
| `packages/core/test/playground.test.ts` | isolated test arenas are deterministic and playable |
| `packages/core/test/example.test.ts` | the example project imports, validates, builds without warnings, and plays (nobody inside walls, minions march, rules fire) |
| `packages/core/test/docs.test.ts` | `PRODUCT_CONSTITUTION.md` equals Part I of `MASTER_SPEC.md`; required documents exist |
| `packages/sync-server/test/server.test.ts` | token auth, revisions and 409 on stale writes, invalid documents, concurrent writers (exactly one wins), assets, manifests, Unity command relay and status, static serving with path-traversal protection, CORS |

### Browser end to end (`npm run test:e2e`, Playwright)

| Spec | Covers |
| --- | --- |
| `journey.spec.ts` | guided MOBA setup, Smart Map Import of the clean test map with color meanings, entity property override, saving a template, lane path and minion spawner, a rule from a recipe, browser playtest: walking, walls, monsters, minions |
| `importCorrections.spec.ts` | hand-drawn map: every color must be decided, a single region corrected by hand, noise confirmed, layout preserved, every decision recorded |
| `mapEditing.spec.ts` | brush, rectangle, guided 180° ghost accepted and overridden, entities with team mapping, move with resync suggestion, resize, erase, undo/redo, close and reopen without loss |
| `mobile.spec.ts` (Pixel 7) | phone layout, bottom navigation, guided setup, touch drawing, pinch zoom, pan, inspector sheet, undo |
| `offline.spec.ts` | the studio reloads, opens the map designer and saves edits with the network off |
| `sync.spec.ts` | two devices: one-tap connect link, copy project, merge, conflict choice, safety snapshot, offline edit kept and sent later |
| `visual.spec.ts` | art playground: style, palette, lighting, shadows, outlines change the rendered pixels, persist, and reach the Unity manifest |
| `unity.spec.ts` | Unity project zip (bridge package identical to the repository incl. `.meta`, manifests, auto-generation list, test framework); live connection with a stand-in for the Unity bridge: commands wait while Unity is away, are delivered on reconnect, the studio syncs before generating, stable ids, results and report shown |
| `example.spec.ts` | the example project imports through the home page, builds for Unity without warnings, and plays in the browser |

### Unity bridge without Unity (`npm run unity:check`)

1. Builds the core and generates manifests for scripted scenarios (every test arena, a wall with a
   gap, a lane with minions, a monster camp with bounty/loot/buff/timed rules, and the full example map)
   and checks them for JsonUtility compatibility.
2. Replays each scenario in the TypeScript simulation and in the C# port shipped in the package
   (`Runtime/Core`) and compares every unit (position within 2 cm, HP, state, gold, XP, items) at every
   snapshot and every log event, plus the RNG sequence. Also checks that no unit is ever inside a wall
   or water footprint, that the player crosses the gap and not the wall, that minions spawn and fight,
   that monsters die and rules fire.
3. Compiles `Runtime`, `Editor` and the EditMode tests against Unity reference assemblies
   (UnityEngine/UnityEditor from `unity3d.sdk` 2021.1, NUnit 3.5), with warnings shown.
4. Checks every component class lives in a file of the same name (Unity requirement) and every package
   file has a `.meta` file.

## Acceptance criteria (MASTER_SPEC §37)

Status terms: **Verified** = an automated test in this repository exercises it end to end.
**Verified without Unity** = everything Eden Studio does for it is tested, and the Unity side is
compiled and its logic tested outside Unity, but it has not been run inside a Unity editor (see below).
The developer's real Heroes of Eden map has not been supplied: all map tests use the representative test
maps in `examples/maps`, and nothing here claims validation against the real map.

| # | Criterion | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Open Eden Studio on desktop or mobile | Verified (desktop and emulated phone) | all specs (1440×900); `mobile.spec` (Pixel 7). A physical phone uses the sync server's network link (README) and was not available here. |
| 2 | Create a project through guided questions | Verified | `journey`, `mobile`, `foundation.test` |
| 3 | Import a color-coded map | Verified (test maps) | `journey` (clean map), `importCorrections` (hand-drawn), `import.test` |
| 4 | Assign meaning to colors | Verified | `journey`, `importCorrections` |
| 5 | Correct ambiguous regions | Verified | `importCorrections`, `import.test` |
| 6 | Continue editing the imported map | Verified | `journey` (template, lane, spawner on the imported map), `example.spec` |
| 7 | Draw, erase, move and resize | Verified | `mapEditing`, `mobile`, `edit.test` |
| 8 | Place structures and spawn points | Verified | `mapEditing`, `journey`, `unity.spec` |
| 9 | Exact 180° rotational guidance | Verified | `mapEditing` (exact counterpart coordinates), `symmetry.test`, `edit.test` |
| 10 | Accept or override suggested placements | Verified | `mapEditing` (accept, place elsewhere, resync), `edit.test` |
| 11 | Configure entity properties, paths and basic rules | Verified | `journey`, `rules.test`, `sim.test` |
| 12 | Save, close and reopen without loss | Verified | `mapEditing` step 8, `offline`, `visual`, portable round trip in `foundation.test` |
| 13 | Edit while Unity is disconnected | Verified | `unity.spec` (live test edits while Unity is away), `offline` |
| 14 | Reconnect and synchronize safely | Verified (studio and server); Unity side verified with a protocol stand-in | `sync.spec`, `server.test`, `unity.spec` |
| 15 | Generate a functional Unity scene | Verified without Unity | `unity.spec` (export), compile check, EditMode tests written (`RegenerationIsIdempotent`, …) but not run |
| 16 | Walk with a controllable character | Verified without Unity | C# simulation parity (6435 checks), browser playtest in `journey`/`example.spec`; Unity input not run |
| 17 | Wall collision and navigation | Verified without Unity | parity footprint checks, `sim.test`, `journey`; NavMesh tests written (`NavMeshPathGoesThroughTheGapNotTheWall`, …) but not run |
| 18 | Monster and minion behavior | Verified without Unity | parity scenarios, `sim.test`, `journey`, `example.spec`; `MinionsAndMonstersBehaveOnUnityNavMesh` not run |
| 19 | Change visual settings in a test environment | Verified in the studio; Unity HUD panel not run | `visual.spec` (art playground); Unity: V panel in play mode |
| 20 | Modify and regenerate without duplicates | Verified without Unity | stable ids across regenerations in `unity.spec`; `RegenerationIsIdempotent` and `RegenerationPreservesManualWork` written but not run |
| 21 | Open the generated Unity project independently | Verified without Unity | zip contents in `unity.spec`; opening in Unity not run |

## Verification that needs a Unity editor

**Blocker:** this development environment cannot run the Unity editor (no Unity installation, no
display, and Unity's download servers are not reachable from here). Everything that does not need the
editor is verified above. To finish verification on a machine with Unity:

### A. Prepare

1. Install Unity Hub and Unity **2022.3 LTS** (the export targets 2022.3.62f1; any 2022.3 or newer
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

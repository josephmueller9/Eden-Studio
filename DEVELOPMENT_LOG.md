# Development log

Newest entries last. Each entry separates what was decided, what was completed, and what is blocked.
"Rule n" refers to the non-negotiable rules in `CLAUDE.md`; "section 3.x" to `PRODUCT_CONSTITUTION.md`.

## 2026-12-10 — Milestone 1: environment, architecture and decisions

**Environment found.** Linux container, Node 22, .NET SDK 8, Chromium with Playwright, network
limited to package registries (npm, NuGet). No Unity installation, no display, and Unity's download
servers are not reachable. The referenced notes repository (`LoC-obsidian`) was empty, so
`MASTER_SPEC.md` is the only source of requirements. The Heroes of Eden map was not supplied.

**Decisions**
- *Web studio + shared TypeScript core + optional local server + Unity package.* A PWA gives one
  codebase for desktop and phone (section 3.13), works offline (rule 4) and needs no installation
  on a phone. All design logic lives in `packages/core` with no DOM or network, so it is testable and
  reusable by the server, tools and future runtimes. A native desktop wrapper is deferred: the
  installable PWA covers the need without another dependency.
- *Project document as the single source of truth*, versioned, with stable ids and a migration table;
  portable `.eden.json` files include assets (rule 10).
- *Engine-independent build manifest (`eden-build` v1)* between the studio and Unity (rule 5),
  designed for Unity's `JsonUtility` (no nulls, no nested arrays) so the Unity package needs no
  third-party JSON library.
- *Registry of modules* (entity types, properties, rule triggers/conditions/actions) with per-runtime
  support flags: no mechanic is hard-coded for Heroes of Eden, every mechanic is configured through
  data, and unsupported rules are marked instead of ignored (rules 2 and 14).
- *Symmetry as pure geometry* with ghosts that never touch committed data (rule 6).
- *Smart Map Import never guesses:* every color needs an explicit meaning, uncertain spots must be
  confirmed, suggestions are only applied when clicked, and the source image stays in the project
  (rule 7).
- *Undo/redo with Immer patches*, autosave to IndexedDB, snapshots with partial restore (rule 9).
- *Sync with optimistic concurrency and three-way merge;* conflicts are shown, never auto-resolved,
  and a safety snapshot precedes any replacement (rule 4).
- *One simulation, two languages.* The browser playtest uses `packages/core/src/sim`; Unity uses a
  line-by-line C# port. Because Unity cannot run here, the port is verified by replaying scripted
  scenarios in both and comparing every state and event. This also makes the browser playtest a
  faithful preview of Unity behavior.
- *Unity NavMesh at play time with the shared grid as fallback.* The manifest carries the eroded
  navigable area so grid navigation is identical in every runtime.
- *Idempotent generation keyed by stable ids* with recorded generated transforms, so regeneration
  updates in place and keeps the developer's manual work (rule 5).
- *Unity bridge commands are a fixed set* (generate, play, stop); the server cannot make Unity run code
  (rule 12).
- *Unity 2022.3 LTS as export target, 2021.3 as minimum;* built-in render pipeline shaders with a
  fallback to the active scriptable pipeline's default shader.

## 2026-12-10 — Completed

- Core library (`43e2c01`): schema, registry, geometry, Smart Map Import, symmetry, editing, templates,
  rules, questions, journey, history, portable files, merge, build manifest, simulation, test maps.
- Studio (`e716ae6`): guided journey, map designer, import wizard, symmetry tools, world population,
  rules editor, data pages, art direction playground, playtest, sync client, Unity export.
- Browser tests (`5936364`): journey and map editing; fixed 3D face winding and selection handles on
  tiny shapes.
- Sync server and Unity bridge (`d39264d`): server with revisions, history, assets, manifests and Unity
  relay; Unity package with C# core, runtime, editor and EditMode tests; parity and compile checks.
  The parity check first found 5 differences (condition labels, navigation built differently from
  triangles than from Clipper offsets); fixed by putting labels and the navigable rings in the manifest.
  C# `Math.Round` (banker's rounding) replaced by JS-compatible rounding.
- More browser tests (`802fa39`): phone layout, offline reload, two devices with conflicts, visual
  settings, Unity export and live relay. Defects they found and fixed:
  - phone: the closed inspector sheet covered the tool bar and bottom navigation; the first map fit
    used a default size before the canvas was measured;
  - offline: the service worker missed precached scripts when the host sends `Vary: Origin` and
    answered with the app page instead of the script (blank page offline);
  - the studio read a field of the Unity generation report that the bridge never sends;
  - after resolving conflicts the status claimed "merged without conflicts".
- Example project and two core fixes (`76fcc9e`):
  - `examples/projects/moba-example.eden.json`, generated from the representative test map;
  - Smart Map Import: entity markers left holes in the ground, so imported spawns and camps stood over
    nothing (a spawn in Unity would have had no floor). The ground under a marker now belongs to the
    area around it, and the preview says so;
  - navigation: line of sight sampled points every 12.5 cm and could clip the corner of a blocked cell,
    which let a minion walk into a turret's footprint on the example map. It now walks every crossed
    cell exactly, in TypeScript and C#; the parity check replays the full example map.
- Documentation: `README.md`, `ARCHITECTURE.md`, `TESTING.md` (acceptance matrix, Unity steps),
  `ROADMAP.md`, `PRODUCT_CONSTITUTION.md` (kept identical to the spec by a test), this log.
- Added a browser test for correcting ambiguous regions on the hand-drawn map; fixed the parity
  scenario's random rule ids so committed Unity test data no longer changes on every run.

### Unity verification in one command (2026-12-10)

- **Decision: one shared Unity project layout.** `packages/core/src/unityProject.ts` (`unityProjectFiles`)
  defines the exported Unity project once. The studio's "Download Unity project" zips it, and
  `npm run unity:verify` writes it to disk, so what gets verified is exactly what developers download.
  `safeFileName`/`mapFileName` moved there too; an empty map name now falls back to the map id exactly
  like the bridge's `EdenUnity.MapFileBase` (before, the studio produced `project-<id>`).
- **`EdenStudio.Editor.EdenVerify`** (new, `Editor/EdenVerify.cs`, menu **Eden Studio › Verify Project**):
  generates, checks structure (root, unique stable ids, each entity once, meshes and colliders, game
  controller and manifest, camera, HUD, light, shaders), regenerates (0 created/updated/removed, same
  object count), reopens the saved scene, builds the Unity NavMesh and runs the simulation on it (walk,
  no unit inside walls, minions, monster fight), optionally builds a player, then drives real play mode
  (click command, HUD collision check, unit views, camera, live visual change). Play mode reloads
  scripts, so the run keeps its state in `SessionState` and `Library/EdenStudio/verify-state.json`
  and resumes after the reload. Batch mode exits with 0/1/2.
- **`tools/unity-verify.mjs`** (`npm run unity:verify`): writes the project, finds Unity through Unity
  Hub's folders (2022.3 LTS preferred, then Unity 6; `--unity` or `UNITY_PATH` to choose), runs the
  EditMode tests and `EdenVerify.Run`, explains license/compile/package problems found in the logs, and
  writes `tools/.unity-verify/unity-verify-summary.md`.
- **Bug found by its tests:** a dangling `else` meant Unity Hub's default Linux folder was never searched;
  fixed with braces.
- **What this does not prove yet:** the C# compiles against Unity reference assemblies and the driver is
  tested with a stand-in executable, but neither `EdenVerify` nor the EditMode tests have run inside
  Unity. The developer's computer showed up in Remote Control, but its folders ("Obsidian Vault",
  "Eden Studio" on the Desktop) are not offered to cloud sessions, so the run could not be started from
  here. Next step: run `npm run unity:verify` on that computer (for example in a `claude remote-control`
  session started in the cloned repository) and record the summary below.

### Defect found while preparing the Unity run: unreachable jungle (2026-12-10)

- To exercise `EdenVerify`'s thresholds before anyone runs Unity, its gameplay smoke test moved to
  `Runtime/Core/SmokeTest.cs` and now also runs in `npm run unity:check` (grid navigator) on every
  scenario. It failed on 3 scenarios:
  - **Test-logic errors (fixed):** the walk target could lie next to a boss, which killed the character,
    and "distance moved" then measured the respawn. Walk targets now avoid monster aggro and enemy
    turret ranges, and progress is measured by the closest approach to the target.
  - **Real defect (fixed):** in the representative map `moba-clean.png` the two jungles sit on the river
    and are not joined to any lane, so all 4 monster camps of the example project were unreachable
    islands (3 separate walkable areas). Smart Map Import was right to keep the drawing as it is, but:
    1. Eden Studio did not say so. **New validation warning** (Issues page and Unity pre-check):
       "… cannot be reached on foot from any player spawn" for monsters, bosses, vendors, NPCs, chests
       and portals, computed from the same navigable area Unity's NavMesh gets (ground minus walls and
       water, shrunk by the character radius), with a fix hint.
    2. Clicking an unreachable monster left the character "chasing" in place forever. **Attacking an
       unreachable unit now returns "X cannot be reached from here: no walkable route."** and logs it,
       in the TypeScript simulation and its C# port (parity re-verified).
    3. **The example project now shows the fix as a developer would make it:** after the import it
       paints two walkable jungle trails with guided 180° symmetry (each trail painted once, the
       mirrored ghost accepted). One connected walkable area; the nearest camp is fought and defeated
       in the browser simulation and in the C# smoke test.
  - The source PNGs are unchanged; the import tests still validate the drawing as drawn.

### First run inside Unity: `npm run unity:verify` passes (2026-12-10)

Run on the developer's Windows 11 computer: Unity **2022.3.62f3** (installed through Unity Hub 4.0.3;
the 2022.3.62f1 the export targets carries a security alert in Unity Hub, so the newest 2022.3 patch was
used), Node 22.24.0, .NET SDK 11.0.100, Direct3D 11.

- **First run: failed** (1 of 6 EditMode tests, 1 of 3 checks). Two real defects in the Unity package,
  neither visible to the compile check:
  1. **Scene generation threw `MissingComponentException`** ("no 'MeshFilter' attached to Ground").
     `EdenSceneGenerator` used `go.GetComponent<T>() ?? go.AddComponent<T>()` in 13 places. In the
     editor a missing component is a "fake null" object that only Unity's `==` treats as null; C#'s `??`
     does not, so the component was never added. Replaced by a `Need<T>(go)` helper that uses `!= null`.
  2. **`EdenNavMeshNavigator.Dispose` called `Object.Destroy`**, which Unity refuses outside play mode
     ("Destroy may not be called from edit mode"); 3 NavMesh EditMode tests failed on the logged error.
     It now uses `DestroyImmediate` in edit mode and `Destroy` in play mode.
- **Windows portability fixes in the tooling** (these had only run on Linux/macOS before):
  - `unity-verify` driver tests: the macOS `.app` path was joined with the host's `path` (backslashes on
    Windows), now `path.posix`; the Node stand-in for Unity could not be started by its shebang on
    Windows (`EFTYPE`), so the driver now starts a `.mjs`/`.js` stand-in through Node itself.
  - `unity:check`: spawned `npx`, a `.cmd` shim that `spawnSync` cannot start on Windows (`ENOENT`); it
    now runs `node_modules/typescript/bin/tsc` and the meta generator through `process.execPath`. The
    parity runner targets `net8.0`; it now sets `RollForward=Major`, so a machine with only a newer
    .NET runtime (here .NET 10/11) can run it.
- **Second run: PASSED.** EditMode tests 6 of 6; generation, NavMesh simulation and play mode 26 of 26:

| | Map | Check | Detail |
|---|---|---|---|
| PASS | Twin lanes | manifest | format eden-build v1, 21 entities, 13 meshes, 5 walkable rings |
| PASS | Twin lanes | generate | 40 created, 0 updated, 0 unchanged, 0 removed in 0.43 s |
| PASS | Twin lanes | map root | 1 root object for map id map_cza18fml02 |
| PASS | Twin lanes | stable ids are unique | 66 generated objects, no duplicated id |
| PASS | Twin lanes | every entity generated once | 21 entities |
| PASS | Twin lanes | meshes and colliders | 13 meshes, 5 with colliders |
| PASS | Twin lanes | game controller | Eden Game uses Assets/EdenStudio/Data/twin-lanes-8fml02.eden-build.json, navigation UnityNavMesh |
| PASS | Twin lanes | camera and HUD | 1 camera rig, 1 camera, 1 HUD |
| PASS | Twin lanes | sun light | 1 generated light |
| PASS | Twin lanes | materials and shaders | 59 renderers |
| PASS | Twin lanes | regenerate without duplicates | 0 created, 0 updated, 39 unchanged, 0 removed; objects 110 → 110, generated markers 66 → 66 |
| PASS | Twin lanes | saved scene reopens | 110 objects after reopening |
| PASS | Twin lanes | scene in build settings | listed and enabled |
| PASS | Twin lanes | Unity NavMesh | built from 5 walkable rings |
| PASS | Twin lanes | character walks | (108.1, 12.1) → (80.0, 40.0), 39.6 m: came within 0.0 m (Unity NavMesh) |
| PASS | Twin lanes | no unit inside walls or water | 13764 unit positions over 60 s (Unity NavMesh) |
| PASS | Twin lanes | minions spawn and walk their lanes | up to 10 minions at once, furthest walked 59.1 m |
| PASS | Twin lanes | monster fights back | Monster camp 3 defeated; idle, chasing, dead; character hp 600 → 502 |
| PASS | scene | play mode starts | Unity NavMesh navigation, 17 units |
| PASS | scene | Unity NavMesh in play mode | the character walks on the Unity NavMesh |
| PASS | scene | play mode runs | 45.0 s of game time in 11.3 s |
| PASS | scene | character walks (play mode) | clicked (80.0, 40.0), 39.6 m away: came within 0.0 m |
| PASS | scene | collision check (play mode) | 9964 unit positions, 0 inside walls or water |
| PASS | scene | units are visible | 26 unit views for 26 living units (9 minions, 4 monsters) |
| PASS | scene | camera follows the character | following Player [u1] |
| PASS | scene | visual settings apply live | sun intensity 1.10 → 0.30, shadows None |

- **Not yet done by a person:** `TESTING.md` steps D (play it yourself), E (regenerate after editing by
  hand) and F (live connection).

### Standalone player and Unity 6 (2026-12-10)

- `npm run unity:verify -- --build` **passes in Unity 2022.3.62f3**: EditMode 6 of 6, checks 27 of 27
  (the 26 above plus `player build`: StandaloneWindows64, 67.5 MB, 0 errors, 4 warnings, 11 s).
- `npm run unity:verify -- --build --unity "C:\Program Files\Unity\Hub\Editor\6000.6.12f1\Editor\Unity.exe"`
  **passes in Unity 6000.6.12f1** (Direct3D11): EditMode 6 of 6, checks 27 of 27, with the same numbers
  for generation, regeneration, NavMesh and play mode; player 92.4 MB, 0 errors, 6 warnings, 22 s. No code
  change was needed for Unity 6.
- The Unity 6 player (`moba-example.exe`) was launched windowed for 20 s with no Eden Studio running: it
  stayed up, its log has no exceptions or errors, and it logged
  `[Eden Studio] Playing "Twin lanes" with Unity NavMesh navigation (17 units at start)`. Nobody played
  it by hand: that remains step D/G for a person.
- Unity 6 logs `.unity-verify is not a valid directory name` twice while opening the project, because
  the folder name starts with a dot. It is harmless (every check passes), so the folder was not renamed.

### Review of the first Unity run; guard against the fake-null defect (2026-12-10)

Reviewed commit 4e77026 (the run above) in the cloud session. Follow-ups:
- **Guard:** `unity:check` now fails on `??` or `?.` after a call that returns a Unity object
  (`GetComponent*`, `AddComponent`, `Shader.Find`, `FindObjectOfType`, `Resources.Load`,
  `LoadAssetAtPath`, `Instantiate`), so the `?? AddComponent` defect cannot return unseen. Proven by
  putting the old line back: the check failed on both sites, then passed once restored.
- The one remaining case, `Shader.Find("Standard") ?? Shader.Find("Unlit/Color")` in
  `EdenGenerationTests`, now compares with `== null`.
- **Exported projects now target Unity 2022.3.62f3** (`UNITY_EDITOR_VERSION`), the version verified
  above; Unity Hub shows a security alert for 2022.3.62f1.
- Results here (Linux): typecheck clean; `npm test` 15 files, 94 tests; `test:e2e` 10 passed;
  `unity:check` 6458 checks, 0 failures. Rerun `npm run unity:verify` on a computer with Unity to
  confirm in the editor (the changes do not touch generation or play code paths).
- **Confirmed in the editor (Windows, after rebasing onto this commit):** typecheck clean; `npm test` 94;
  `test:e2e` 10; `unity:check` 6458 checks, 0 failures, "No ?? or ?. on Unity objects";
  `npm run unity:verify -- --build` passes in Unity 2022.3.62f3 and Unity 6000.6.12f1 (EditMode 6 of 6,
  checks 27 of 27 in each).

### `unity:verify` now covers the live connection and the standalone player (2026-12-10)

So that the next run in Unity also covers `TESTING.md` steps F and G (only step D, playing by hand, is
left to a person):
- **Live connection (F):** while Unity is closed, the driver starts an in-process sync server on
  `127.0.0.1`, syncs the project (revision 1), moves one monster camp 2 m within its walkable area
  (revision 2; `liveEdit` checks with `navigableAreas` that play mode and reachability stay the same) and
  queues a generate command. `EdenVerify -edenLive <expectation.json>` connects the real bridge for that
  run only (`EdenBridgeConnection.ConnectForSession`; the saved connection in EditorPrefs is untouched), and
  checks that the waiting command runs and reports back, the scene's manifest is revision 2, the camp's
  object is at its new position and no id is duplicated. The driver then asks the server whether Unity
  connected and the command is `done`. Unity runs are now asynchronous (`spawn`) so the server can answer.
- **Standalone player (G):** the player is now built by default (`--skip-build` to skip). After Unity
  exits and the sync server is stopped, the driver starts it with `-batchmode -nographics
  -edenPlayerCheck <file>`; `EdenPlayerCheck` (runtime, inert without that argument) plays the first
  scene: game starts on the Unity NavMesh, character walks to a reachable point, 0 positions inside walls
  or water, minions spawn; it writes the result and quits.
- **Bridge fixes found while doing this:** an `InvalidOperationException` from `SendWebRequest` (Unity
  refuses plain `http://` to other computers unless Project Settings allow it; `localhost`/`127.0.0.1`
  are always allowed, per Unity's `InsecureHttpOption` docs) left the request marked in flight forever,
  so the bridge stopped polling; it now reports how to allow it and keeps polling. In batch mode the
  bridge no longer uses the saved connection, so a command queued in the developer's own studio cannot
  run inside a command-line verification.
- Verified here with a stand-in Unity that speaks the bridge protocol to the real sync server and a
  stand-in player (`tools/test/unity-verify.test.ts`, 7 tests), and by compiling against Unity's reference
  assemblies. **Not yet run inside Unity**: the next `npm run unity:verify` on the developer's computer.

### Smart Map Import for maps drawn like the Heroes of Eden map (2026-12-10)

A trial import of the supplied Heroes of Eden map (meanings not yet confirmed by the developer, so this is
not an acceptance result) showed general gaps, not Heroes-specific ones:

- Dark boundary lines between areas (the map's legend says "Boundary line — NOT a wall") became walls or,
  when ignored, empty gaps between lanes and jungle. New answer for a color or region: **boundary line**
  (`OUTLINE`); `splitOutlines` gives every pixel of the line to the nearest area (breadth-first), so the
  areas meet in its middle. A line between an area and the background goes to the area (the map edge).
- Emblems drawn in several pieces (MAGISTER: a red disk, a dark-red ring, a red centre and a black label)
  became 2-4 objectives with a hole under them. Now marker pieces of one kind that touch are one entity at
  their combined centre (a warning says how many were joined), and the ground under the whole marker is the
  area around it. A spot drawn inside a marker is asked about (`inside-marker`); details can be answered
  per color with **part of the drawing around it** (`MERGE`, previously only per region).
- Turret dots with dark outlines left wall rings in the lanes. Rings around a marker (one area color
  covering at least 80 % of its border, at most 3× its size, often split into arcs) are asked about
  (`marker-outline`), with a batch answer.
- The legend and title around the framed map were imported as walls. `ImportSettings.crop` analyses part
  of the image; `analysis.suggestedCrop` (largest shape on the background that covers at least 90 % of the
  image border) is offered as a question with a preview, only when something lies outside the frame or
  the margins are wide. The source image is still stored whole and placed with `importReferencePlacement`;
  the map renderer clips the overlay to the map.

On the Heroes map with tentative meanings: one objective for MAGISTER with grove ground under it, no gaps
along boundary lines, turret rings removed, the legend left out. Still open for acceptance: the developer's
meanings (yellow dots, magenta marks, corner arcs, the DRAGON emblem, which is drawn as many stripes and
would be marked region by region or placed after import).

New test map `examples/maps/moba-page.png` (generated, not the developer's map) covers all of this;
`import-drawings.test.ts` and `importDrawing.spec.ts` test it.

### Heroes of Eden map: import acceptance (2026-12-10)

The developer answered what each mark means (recorded in `packages/core/test/heroes-acceptance.test.ts`):
turrets (red / cyan on the lanes), monster camps (red in the jungle), lanterns (yellow), decoration (corner
arcs), brush (green), walkable river (blue band), bosses (MAGISTER, DRAGON), entrances (magenta).

Result with those answers: 13 red and 13 blue turrets, 12 camps, 12 lanterns, 4 entrances and 2 bosses,
matching a count by eye on the image; turrets, camps and lanterns map onto each other under 180° rotation
within 4 m (the map is hand-drawn); boundary lines leave no gaps; the legend is left out; more than 97 % of
the map is covered. The DRAGON emblem sits on the river where the jungle meets it; the ground under it is
filled with the jungle around it (both walkable).

Found and fixed on the way:
- Box selection in the import wizard: several regions at once (the DRAGON emblem is drawn as ~70 stripes).
  A region is selected when it lies entirely inside the box; selecting by centre picked up the long
  boundary-line network whose centre happened to fall inside.
- A speck of an entity color far smaller than the other marks of its kind (4 px of emblem red inside a
  corner arc became a third boss) is now asked about.
- New entity type `capture-point` for the lanterns, configurable (hits to claim 3, spells count no,
  can be claimed back yes, vision radius). Not executable yet: it needs vision, which is planned
  (`ROADMAP.md`). Brush is stored as `grove` zones, also marked planned. This follows rule 14.

Decisions:
- The map image is the developer's work: it is kept out of the public repository
  (`examples/maps/private/`, ignored by git) until the developer says it may be published. The test is
  skipped where the image is absent.
- Not done yet: player spawns and minion lanes are not drawn on the map; the developer places them, then
  the map can be generated and played in Unity.

### Hosted copy for phone and desktop (2026-12-10)

The developer asked for one link that installs on a phone like an app, and one easy launcher on the
desktop, with no developer steps. Decision: publish the built studio (static, offline-first, projects
stored on the device) to GitHub Pages from the `gh-pages` branch: https://josephmueller9.github.io/Eden-Studio/.
The same link installs on the desktop from Edge or Chrome (desktop icon and Start menu entry), which
needs nothing on the computer.

- `tools/deploy-pages.mjs` (`npm run deploy:pages`) copies `apps/studio/dist` (without source maps) to a
  fresh `gh-pages` commit and force-pushes it. The app already uses relative paths and hash routing, so
  it runs under `/Eden-Studio/`.
- Added PNG icons (192, 512, maskable 512, Apple 180) and the home-screen meta tags; iOS does not use SVG
  icons. The service worker precaches them.
- Vercel was not used: deploying files through the connector would pass every built file through the
  conversation, and the Git-linked project needs a GitHub login connection on the Vercel account.
- Limits: the hosted copy has no sync server, so devices do not sync and the live Unity connection
  needs the local `npm start`. Projects move between devices as exported files.

### Green theme and a color finder for Smart Map Import (2026-12-10)

The developer asked for a sleeker interface with green as the main color, and reported that while picking
a color during import it was hard to see which marks on the map belonged to it.

- **Palette.** At the developer's request the theme uses one combination from Sanzo Wada's *A Dictionary
  of Color Combinations* (Seigensha, based on his 1933-34 *Haishoku Soukan*): No. 294, Cossack Green
  `#437742`, Sulphur Yellow `#f5ecc2`, Cream Yellow `#fdbf68` and Salvia Blue `#97acc8` (values from the
  open dataset github.com/mattdesl/dictionary-of-colour-combinations). Each color has one job: green for
  the brand, primary buttons, selection and progress; Sulphur Yellow tints the neutrals; Cream Yellow marks
  "in progress"; Salvia Blue is information. Danger keeps a brick red outside the combination so errors
  never look decorative. Raw color ramps (`--g-*`, `--n-*`) are separate from the tokens the components
  use (`--brand`, `--line`, ...), following common design-system practice. White text on Cossack Green has
  a 5.3:1 contrast (WCAG AA). Muted text on the page background is 4.7:1.
- **Look.** Same layout and class names (the tests rely on them). Changes: a dark green gradient header;
  a navigation pill with an accent bar; softer shadows and 14 px radii; visible keyboard focus rings;
  hover states on buttons, chips and options; a blurred modal backdrop. The app icon, `theme-color` and
  manifest colors now use the same palette.
- **Color finder.** While a color is picked, every other pixel of the preview is grey, low-contrast and at
  the opposite brightness: dark around light colors and light around dark ones (WCAG relative
  luminance above 0.3 counts as light). The picked color keeps its own color, or its meaning's color once
  it has one; before, unassigned colors in the Meaning view showed as magenta. A one-pixel outline in
  black or white thickens tiny marks. Every small mark, at most 4% of the image's side, gets a pulsing
  ring (white on dark maps, dark on light maps), and marks close together share one ring. A bar under
  the map names the color, counts the circled marks, and offers "Show all colors". A picked region is
  painted orange, blue or magenta, whichever is furthest from the picked color. Checked on the
  developer's Heroes of Eden map: all 12 lanterns are ringed on a dark map, and the red turret dots on
  a light map.
- **Test.** `importDrawing.spec.ts` checks that picking the turret color leaves no other hue on the
  preview, rings the 4 turrets, and that "Show all colors" ends it.

### Step E by script in `unity:verify` (2026-12-10)

The developer's PC ran `npm run unity:verify -- --build` at edaa176: everything passed, including the live
connection (F) and the standalone player run on its own (G). That leaves D (play by hand) and E (edit the
scene by hand, then regenerate). E is now scripted like F and G. `EdenVerify.VerifyManualWork` copies the
first scene into `Assets/EdenStudio/_VerifyManualWork` and moves a turret there. It adds "My cube" under
Entities, gives a wall a material asset of your own, and saves. It then changes the blueprint the way the
studio would (a monster camp moves 3 m, the vendor is deleted). It reopens the saved file and regenerates
through `EdenSceneGenerator.Generate`, the same path as the menu.

Expected: 0 created, 1 updated, 1 removed. The turret keeps your position, the cube and the material are
yours, and each id appears once. A second regeneration has nothing to do. The copy, its manifest and the
material are deleted afterwards. The copy is taken out of the build settings, and the previous
"last generation" report is restored. This repeats, in a real project and through a saved scene file, what
the EditMode test `RegenerationPreservesManualWork` checks in memory. It compiles against the Unity
reference assemblies (`unity:check`, 0 warnings); it has not run inside Unity yet.

### First real-phone test (iPhone, hosted copy) — two fixes (2026-12-10)

The developer opened the hosted copy on an iPhone and reported two problems:
- **The header sat under the status bar** and could not be seen or tapped. The page asks iOS to draw
  under the status bar (`viewport-fit=cover`, `black-translucent`) but did not keep its content clear of
  it. The header, the bottom navigation, the phone menu, the inspector sheet and dialogs now add the safe
  areas (`env(safe-area-inset-*)`, through `--top-h` / `--bottom-h`), and dialogs size to `100dvh`
  (falling back to `92vh`) so they fit between the status bar and the home indicator. Checked in an
  emulated iPhone 14 with a simulated 47 px status bar: the header starts below it.
- **Step 3 (Check) of Smart Map Import seemed to have no way to finish.** "Next: preview" stays
  disabled until every question is answered, sat at the very bottom of a long dialog, and did not say
  why. Back/Next of every import step now stay pinned at the bottom of the dialog, and a disabled Next
  says what is left ("Answer the 3 items above to continue", "Pick a meaning for 2 more color(s)
  first"). `importDrawing.spec` checks the message appears and goes away once everything is answered.


- ~~**Unity editor not available.**~~ Resolved 2026-12-10: `npm run unity:verify` passes in Unity
  2022.3.62f3 and Unity 6000.6.12f1, standalone player included, on the developer's computer (above).
  F (live connection) and G (player runs on its own) are checked by `unity:verify -- --build` and passed
  at edaa176. Remaining by hand: `TESTING.md` steps D (play) and E (edit the scene, then regenerate).
- ~~**Heroes of Eden map not supplied.**~~ Supplied 2026-12-10. The acceptance test is
  `heroes-acceptance.test`. The image is kept out of the public repository
  (`examples/maps/private/`, git-ignored) until the developer says it may be published.
- **Real-phone test in progress.** The phone layout is tested in an emulated Pixel 7 (touch events,
  viewport). The developer is now testing the hosted copy (https://josephmueller9.github.io/Eden-Studio/)
  on an iPhone; the first two problems found (header under the status bar, step 3 of the import) are
  fixed above. Not yet finished.

## MOBA toolkit from the developer's Heroes of Eden rules (2026-12-10)

The developer gave the Heroes of Eden / League of Cronous rules in chat (the Obsidian vault is on a
PC that cannot be reached). Each rule is built as a general, configurable piece, not Heroes-only code:

- **Project schema v2**: a `match` section (team size with bots, starting gold, hero bounty
  `heroKillGold + heroKillGoldPercent`% of unspent gold, kill-credit window, away-from-base speed bonus
  and arc, fog of war and vision radius, hero levels with respawn time scaling from level 1 to max).
  v1 projects migrate with the old behaviour (everything off).
- **Gold drops** (minions, monsters, bosses): `rewardDelivery: drop`, owner = killer's team or the
  opposite team, lock time, lifetime, pick-up range, share % to the nearest ally, gold for helpers.
- **Boss arenas**: stationary, damage per second and slow inside the arena, stops fighting when no hero is
  inside, gradual regeneration (% per second).
- **Team buffs**: `buff.apply` target `killer-team`; duration 0 = until the match ends; stacking
  `refresh` or `add`; new stat `shopPrice` (shop discounts). Percent buffs now add up (two −10% = −20%).
- **Capture points** (lanterns) run in the simulation: N hits to claim, every attack is one hit,
  vision radius for the owner, reclaimable.
- **Fog of war**: walls and brush zones (`blocksSight`) block line of sight; units outside vision
  cannot be targeted.
- **Bots** fill the other hero slots: they walk their team's lanes, fight what they see and pick up gold.

Both simulations (TypeScript and the C# port) were changed and the parity check gained a 120 s
bot-only team match (`team-game-autoplay`, 228 events) that matches exactly. The Unity smoke test now
waits for monsters with a delayed first spawn and walks into vision before attacking.
Still to do: drawing drops / fog / lanterns in the playtest and in Unity, the Match settings form,
and the Heroes of Eden project built from the keyed map.

## Gear shop and the RPG loadout (2026-12-10)

The developer described the Heroes of Eden shop. Built as general pieces:

- **Equipment**: items get a slot, tier, required level, stats (`ITEM_STATS`), a consumable heal over time
  and a unique passive (`ITEM_PASSIVES`: lifesteal, extra gold, low-HP shield, wider vision). One item per
  slot; buying another replaces it. Damage, defense, HP, attack speed % and move speed % count in combat.
  Mana, mana per second, magic damage % and cooldown reduction % are stored but marked "not in test
  play yet" (there are no spells in the simulation).
- **Tier sets**: `tierLadder` / the "Make a tier set" form create tier 1..N from tier-1 stats and the % each
  tier is stronger than the one before; chosen stats (move speed for Heroes of Eden) stay the same.
- **Full set before the next tier** (`match.tierRequiresFullSet`): tier X needs every gear slot at tier X−1.
  It is a designer setting in Eden Studio; players of the game cannot change it.
- **RPG loadout** (`match.shopGearLimit`, `match.loadout`): the developer's game is an RPG in which the MOBA
  is one part; a character may only buy gear tiers it owns in the RPG and starts wearing its necklace. The
  simulation (TS option `loadout`, C# constructor `loadout`/`startingItemId`) takes the character's loadout
  from outside, so the RPG save can pass it in later. For testing the default is "every tier".
- Potions: consumables go to the bag; the playtest HUD has a Use button.

Parity: `gear-shop` and `gear-loadout` scenarios (buying, refusals, replacement, shield, potion, loadout
lock, starting necklace) match exactly in TS and C#. Unit tests: `gear.test.ts`.

Playtest: dropped gold is drawn as coins with the amount in blue (your team's), red (the enemy's) or
white (anyone's, after the lock); fog of war darkens what the team does not see and hides enemies;
lantern rings take the owning team's colour; bots have team-coloured rings. `teamGame.spec.ts` checks it.
Match rules (every `match` setting, the gear limit and the test loadout) have their own tab under
Templates & data.

## Heroes of Eden project from the keyed map (2026-12-10)

Built by `examples/projects/private/generate-heroes.mjs` (private, git-ignored, with the map) into
`examples/projects/private/heroes-of-eden.eden.json` and sent to the developer to import in the app.
Smart Map Import of the keyed map, then the developer's answers: 180° mirror of the 9 lane turrets, the
corner circle of each base is the Nexus (5000 HP, chosen default), turrets 2500 HP / 90 / 8 m, three lanes
per team with their own minions (top ×3 HP ×0.7 dmg 33 g each; mid ×0.7 / ×1.9, 30 g; bot ×3.5 / ×3.5,
40 g with 50% shared), waves every 30 s from 0:30, gold drops locked 20 s, 12 camps (40 g, first at 0:30,
respawn 60 s), Magister (top-left circle, 4000 HP, 120 dmg, from 2:00 every 90 s, arena = drawn circle,
20 dmg/s + 15% slow, 20%/s regen, 100 g drop + 50 g to helpers), Old Tusk (bottom-right, 5000 HP,
150 dmg, from 3:30 every 270 s, no gold, −10% shop prices for the killing team for the rest of the game,
stacking), 12 lanterns (5 hits, 10 m vision), fog of war (12 m), 5v5 with bots, 500 starting gold, hero
bounty 200 + 15%, 10 s kill credit, +2% speed away from base over 178°, levels 1–20 with respawn 5→50 s,
shop per base (team only): 5 gear slots × 10 tiers, 4 necklaces, potion.
Chosen defaults to confirm: experience per level 60 (≈ level 20 at 25 min), Magister arena damage 20/s,
Old Tusk heals 20%/s like Magister when left. A 10-minute bot-only match runs without errors (lanes
connected, drops, pick-ups, lantern claims, turrets destroyed, no unit off the walkable ground).
Known: two camps (2 and 7) are drawn on a wall edge; they spawn on the nearest ground and the
validator says so. Bots do not shop yet.

## Constitution conflicts

None so far. Two places where technical reality shaped the choice closest to the rule:
- Section 3.13 asks for a desktop application: delivered as an installable PWA rather than a native
  wrapper (same code, offline capable); native packaging stays on the roadmap.
- Rule 5 (repeatable Unity generation) is guaranteed by stable ids and tested by EditMode tests
  (`RegenerationIsIdempotent`, `RegenerationPreservesManualWork`), which now pass inside Unity 2022.3.

## Latest results (2026-12-10)

All on Windows 11, Node 22.24.0, .NET SDK 11.0.100, Unity 2022.3.62f3, at commit edaa176 (which
includes b3b7050, the automated live connection and standalone player checks):

| Check | Result |
| --- | --- |
| `npm run typecheck` | clean |
| `npm test` | 16 files, 107 tests passed; 1 file skipped (`heroes-acceptance.test.ts`: the developer's Heroes of Eden map is not on this computer) |
| `npm run test:e2e` | 13 passed |
| `npm run unity:check` | 6458 parity and smoke-test checks, 0 failures; compiles with 0 warnings, 0 errors; no `??`/`?.` on Unity objects |
| `npm run unity:verify -- --build` | **PASSED** in Unity 2022.3.62f3: EditMode tests 6 of 6; inside Unity 32 of 32 checks (generation, NavMesh, player build, live connection, play mode); live connection seen from the sync server 2 of 2; standalone player run on its own 6 of 6 |
| Same, Unity 6000.6.12f1 | passed at commit 3d96968 (27 of 27, before the live-connection and player-run checks existed); not rerun at edaa176 |
| Unity by hand (`TESTING.md` D, E) | not yet done |

## 2026-12-10 — Tier growth 35%, per-tier additions, brush trees, Unity team-game display

- **Tier ladder:** `tierLadder` takes `perTierAdd` (a flat amount added each tier, ignoring the % growth). The developer's Heroes of Eden gear now grows 35% per tier on every slot, and greaves' move speed grows +2 per tier (tier 1 +4%, tier 10 +22%). Make a tier set in Data → Items has a "+ per tier" box per stat. Test: `gear.test.ts` "tier ladder options".
- **Brush trees:** grove zones that block sight get deterministic trees (`brushTrees` in TS, `BrushTrees.Place` in C#, compared by the parity check). The browser world draws them as instanced meshes; the Unity scene generator adds a "Brush trees (N)" group per grove that it keeps if locked or edited by hand.
- **Unity runtime (task 18):** enemies the player's team cannot see are hidden (fog of war); lanterns get a ring in the owning team's colour; dropped gold is shown as coins with an amount coloured blue (yours), red (enemy's) or white (anyone's); the HUD shows level, shield, worn gear and Use buttons for potions; the shop panel scrolls and shows level needs, heals and passives. Compiles under `unity:check`; checking it inside Unity still needs the developer's PC.

## 2026-12-10 — Painterly anime style

The developer asked for "painterly, 3d anime cel shades" and for free Unity Asset Store assets.
- **Assets:** not downloaded. Asset Store packages need the developer's own Unity account and a license acceptance inside the Unity editor, which cannot be done from here (and rule 13: never circumvent licensing). The look is built from Eden Studio's own shaders instead, so it works with the placeholders and with any models the developer adds later.
- **Style:** `painterly` (previously "planned") now works. `VisualProfile.painterly` (optional; older projects use `PAINTERLY_DEFAULTS`) holds band softness, shadow colour, rim light strength/colour, brush-stroke strength/size, sky and horizon colours. They are flattened into `BuildVisual`. Art Direction has a "+ Painterly anime look" preset (`painterlyAnimeProfile`) and controls for every value; the Unity HUD's visual panel has the main sliders.
- **Browser:** MeshToonMaterial with a soft, shadow-tinted light ramp, plus rim light and world-space brush noise added by `onBeforeCompile`; a gradient sky background; hemisphere light from below takes the shadow colour.
- **Unity:** new `EdenStudio/Painterly` and `EdenStudio/GradientSky` shaders (built-in pipeline) with the same model; the generator sets the sky as the scene skybox.
- **Fix:** Unity only chose the toon shader for the style name "toon", but Eden Studio sends "cel", so cel-shaded projects got the default shader in Unity. Both names now work, and the HUD offers "cel".
- **Not verified here:** Unity shader compilation (no Unity in this environment). C# compiles under `unity:check`.
- Heroes of Eden (private) now uses the painterly anime profile.

## 2026-12-10 — Hooks for games built on the bridge

The developer's first game on Eden Studio (a Unity MOBA, kept in their own private repository) needed a few generic hooks:
- **Simulation (TS + C#):** `SimUnit.baseMaxHp` and `setBaseMaxHp` / `SetBaseMaxHp` (hero types with their own HP; items still add on top), and `buyFor` / `BuyFor` (purchases for any hero, with the same checks as the player's, so bots can shop). Covered by the `gear-loadout` parity scenario (`baseMaxHp`, `buyFor` ops).
- **Unity runtime:** `EdenGame.Stepped` (after every simulation step) and `Started` events, `EdenGame.ViewOf(unitId)`, `EdenGame.developerKeys` (turns off S/P/Shift+R/+/-), `EdenCameraRig.keyRotate` (turns off Q/E rotation) so games can use those keys.

## 2026-12-10 — Status check: Unity by hand and the real-phone test are still blocked

- **Still blocked:** `TESTING.md` steps D (play in Unity by hand) and E (edit the scene, then regenerate), and a test on the developer's own phone. The developer's computer is in their Remote Control list, but it does not offer its folders (Unity, Eden Studio) to cloud sessions. Checked again today: "not available". The developer is away from that computer.
- **To finish verification:** on the developer's PC, update the Claude desktop app and allow cloud sessions to use the `Unity` and `Eden Studio` folders (Settings → Claude Code → Remote Control). Then run `npm run unity:verify` and play steps D and E from `TESTING.md`. On a phone, open the Studio over the local network (`README.md`, "Phone or tablet") and run the mobile steps in `TESTING.md`.
- **No Eden Studio code changed in this entry.** The developer's web MOBA lives in their own private game repository. It uses the simulation unchanged from `packages/core/src/sim`. Its single-file build was tested under an emulated iPhone viewport (touch, joystick, ability cast, shop; no page errors), which is not a real-device test.

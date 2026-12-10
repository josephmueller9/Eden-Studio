var e=`# Eden Studio Bridge (Unity package)

Turns Eden Studio build manifests (\`*.eden-build.json\`, format \`eden-build\` v1) into playable Unity
scenes, and connects the Unity editor to the Eden sync server so Eden Studio can regenerate and play maps.

Unity 2021.3 LTS or newer (tested by compilation against Unity reference assemblies; see
"Verification status" below). Built-in Render Pipeline recommended (toon/flat/outline shaders);
scriptable pipelines (URP/HDRP) fall back to the pipeline's default lit shader, and the HUD says so.

## What a generated scene contains

\`\`\`
Eden Map: <map name>          root (EdenGenerated kind=root, stable id = map id)
  Terrain                     ground / walls / water / decoration meshes (mesh assets + colliders)
  Entities                    one object per placed entity, with EdenEntityInfo (its configured
                              properties) and a "Placeholder" model built from primitives
  Paths                       lanes and patrol paths (LineRenderer)
  Zones                       zone overlays
  Game                        Sun, Eden Camera (EdenCameraRig), Eden Game (EdenGame + EdenHud)
\`\`\`

Meshes and materials are saved under \`Assets/EdenStudio/Generated/<map>/\`, so the scene opens and
builds without Eden Studio.

## Play

Press Play. \`EdenGame\` runs the Eden runtime simulation (a C# port of the studio's playtest
simulation, verified to produce the same results) on Unity navigation:

- **Navigation:** Unity NavMesh built at play time from the generated ground, with the character's
  radius and height from Eden Studio; blocking entities are carved out. If Unity cannot build a NavMesh,
  the game says so and uses Eden's grid navigation (the same as the browser playtest).
- **Character:** right-click (or left-click, as configured) to move, attack, or use objects; WASD when
  keyboard movement is configured. Camera style, pitch, distance, zoom limits, follow and edge pan come
  from the player settings.
- **Monsters, bosses, minions, turrets, structures, vendors, chests, portals, NPCs** behave as in the
  studio playtest, and **world rules** run (rules that cannot execute yet are listed in the HUD).
- **HUD:** health, currencies, XP, buffs, items, messages, event log (L), why a unit acted (left-click
  it), vendor shop, **collision check** (counts every unit position and reports any inside a wall or
  water), and **visual settings** (V) to try lighting, style, outlines, fog and saturation live.
  Play-time changes never modify your assets.

Replace placeholders with your own models: delete an entity's \`Placeholder\` child and add your model
under the entity object. For the character and minions, assign \`Player Model\` / \`Minion Model\` on
the Eden Game object.

## Regenerating (no duplicates, your work is kept)

\`Eden Studio > Generate Scenes From Data\`, the Eden Studio window, or a command from Eden Studio.

- Every generated object carries \`EdenGenerated\` with the blueprint's stable id; regeneration updates
  it in place. Running it twice creates nothing new.
- Objects you add (anywhere) are never touched.
- Generated objects you moved, rotated or scaled keep your transform (the report says so).
- Renderers you gave your own material keep it.
- A placeholder you deleted is not brought back.
- \`Eden Studio > Lock Selected\` makes regeneration leave an object alone entirely.
- Elements removed in Eden Studio are deleted, unless you added something to them: then they are kept
  and renamed \`[Removed in Eden] …\` for you to decide.
- Copies you make of generated objects (Duplicate) become yours.

Each run writes a report (console, Eden Studio window, \`Library/EdenStudio/last-generation.json\`, and
back to Eden Studio when the command came from there).

## Live connection to Eden Studio

1. Start the sync server from the Eden Studio repository: \`npm run build && npm start\`. It prints a
   connect link like \`http://192.168.1.20:8787/#/connect/<token>\`.
2. In Unity: \`Eden Studio > Open Eden Studio Window\`, paste the link, press **Use**.
3. In Eden Studio (same link), open **Unity**: the status shows "connected"; **Generate in Unity** and
   **Play in Unity** send commands. Unity downloads the map's manifest, regenerates the scene and
   reports back.

The bridge only understands three commands (generate, play, stop). The server cannot make Unity run
code or open arbitrary files.

## Package layout

- \`Runtime/Core\` — pure C# (no UnityEngine): manifest model, grid navigation, simulation, collision
  footprint. Compiled and tested outside Unity by \`npm run unity:check\`.
- \`Runtime/Unity\` — components: \`EdenGame\`, \`EdenHud\`, \`EdenCameraRig\`, \`EdenNavMeshNavigator\`,
  \`EdenVisuals\`, \`EdenPlaceholders\`, markers.
- \`Runtime/Resources/EdenStudio\` — toon, flat and outline shaders (Built-in Render Pipeline).
- \`Editor\` — scene generator, first-open auto setup, bridge connection, window, menus.
- \`Tests/Editor\` — EditMode tests (Test Runner): idempotent regeneration, preservation of manual work,
  NavMesh paths through gaps and never through walls, simulation on Unity NavMesh.

## Verification status

Verified here (no Unity available in the development environment):

- \`npm run unity:check\` compiles \`Runtime\`, \`Editor\` and \`Tests\` against Unity 2021.1 reference
  assemblies (\`UnityEngine.dll\`, \`UnityEditor.dll\`) with C# 9 / .NET Standard 2.1, checks every file
  has a stable \`.meta\`, and replays scripted scenarios on the C# simulation, comparing every unit
  position, hit point, reward and event text with the TypeScript reference simulation.

Needs a Unity editor (steps in the repository's \`TESTING.md\`): scene generation, NavMesh baking,
shaders, play mode, the HUD and the live connection.
`;export{e as default};
//# sourceMappingURL=README-D3HPbHcS.js.map
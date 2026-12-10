# EDEN STUDIO — MASTER DEVELOPMENT GOAL

## 1. Mission

Build Eden Studio, an intuitive, extensible, low-code game development platform that empowers people with little or no programming experience to independently create video games.

Eden Studio is not an AI game generator. Its purpose is to bridge the knowledge gap between what developers envision and what they know how to implement.

The developer remains the creative authority. Eden Studio provides the tools, education, infrastructure and reusable systems necessary to turn their decisions into functional games.

The experience should feel like having an experienced game developer sitting beside you, guiding you through the process one manageable decision at a time.

Heroes of Eden, a combined MMORPG and MOBA, will serve as the initial real-world development and testing project. However, Eden Studio must remain an independent, general-purpose product.

---

# PART I — PERMANENT PRODUCT CONSTITUTION

Save this constitution within the repository and establish instructions requiring all future development agents to follow it.

## 2. Fundamental Principles

- Simplicity must not come at the expense of capability.
- Developers retain creative control.
- Every implemented gameplay mechanic must be configurable without programming.
- New mechanics should expand the reusable toolkit rather than become isolated, game-specific code.
- Complexity should be revealed progressively.
- All established decisions remain editable.
- Developers must be able to experiment safely.
- Existing functionality must not regress.
- Every implemented system must be independently testable.
- Do not present incomplete functionality as working functionality.
- AI must remain optional.
- Developers retain ownership of their projects.
- Avoid unnecessary dependencies, vendor lock-in and architectural complexity.

## 3. Approved Foundational Decisions

### 3.1 Guided Construction

Projects begin empty.

Eden Studio recommends relevant systems based on the developer's selected genre and requirements. Developers consciously approve and configure each system through guided questions.

Do not automatically populate projects with unrequested gameplay mechanics.

### 3.2 Hybrid Architecture

Support independent editing without requiring Unity or the developer's PC to remain running.

Compatible functionality must support offline editing, local persistence and automatic synchronization when connectivity returns.

Connecting to Unity unlocks live rendering, asset importing, functional game generation and playtesting.

### 3.3 Unity First, Portable Foundation

Unity is the initial and only supported game engine.

Store game-design data in documented, versioned, engine-independent formats wherever practical.

Do not spend initial development resources implementing other engine integrations, but avoid unnecessary architectural restrictions that would prevent future support.

### 3.4 Optional AI Mentor and Editor

AI may:

- Explain unfamiliar concepts.
- Recommend configurations.
- Identify conflicting rules.
- Analyze game balance.
- Diagnose problems.
- Propose modifications.

All AI-proposed modifications require explicit developer approval.

Provide previews, change comparisons and rejection options.

Core editing functionality must remain usable without AI, an AI subscription or an external AI API.

### 3.5 Extensible Toolkit

Support reusable modules, custom gameplay systems and eventual visual programming.

Allow new modules to introduce additional entity types, properties, triggers, conditions, actions, editors and runtime systems.

External development agents must be able to extend Eden Studio without rewriting its foundations.

### 3.6 Progressive Development

Generate functional systems progressively.

Provide isolated testing environments so developers can test movement, combat, abilities, shaders, map navigation and world rules independently of an unfinished game.

### 3.7 Dependency-Aware Progression

Developers may revisit completed steps, skip ahead or work outside the recommended sequence.

Identify missing prerequisites, explain their significance and offer guided resolution.

Only prevent operations when genuinely required for correctness or safety.

### 3.8 Progressive Disclosure

Ask one question at a time during initial configuration.

Subsequent questions must adapt to previous answers.

Reveal advanced options when relevant, while allowing experienced developers to access them directly.

Once configured, systems must support quick direct editing without repeating their setup questionnaires.

### 3.9 Impact-Aware Editing

Identify affected dependencies before committing disruptive changes.

Explain consequences and offer resolution options.

Support undo, redo, snapshots, revision history and recovery.

Preserve unrelated project work when restoring individual features wherever practical.

### 3.10 Guided Multiplayer Infrastructure

Guide developers through networking, persistence, authentication, hosting and server requirements.

Recommend infrastructure based on actual gameplay requirements.

Explain potential operating costs before committing to paid infrastructure.

Automate supported configuration processes wherever practical.

### 3.11 Shared Systems and Game Modes

A project may contain multiple interconnected game modes.

Allow characters, equipment, abilities, animations, accounts, resources and other systems to be shared selectively.

Support mode-specific rules and overrides.

### 3.12 Focused Implementation

Maintain a general-purpose architecture while prioritizing features required by Heroes of Eden.

Implement working systems incrementally rather than superficially supporting numerous genres.

### 3.13 Adaptive Workspace

Provide a desktop application and mobile-friendly website/PWA using shared application logic and project data.

Desktop layouts should benefit from additional screen space through simultaneous panels and larger viewports.

Mobile layouts should prioritize focused screens, touch interaction, collapsible controls and convenient navigation.

Do not simply shrink a traditional desktop game editor onto a phone.

### 3.14 Centralized Asset Library

Provide a unified asset library supporting local uploads, Unity assets and future external integrations.

Clearly communicate pricing, ownership, licensing and compatibility.

Never initiate purchases without explicit approval.

### 3.15 Adjustable Education

Provide three educational guidance levels:

- **Minimal:** Questions and configuration options.
- **Standard (default):** Concise explanations, recommended defaults and consequences.
- **Detailed:** Additional explanations and design considerations.

Developers may change this preference at any time.

Interactive educational demonstrations should be optional and accessible independently of guidance level.

Critical warnings must remain visible regardless of educational preferences.

### 3.16 Initial Playable Prototype

The initial major milestone must produce a functional Unity prototype generated through Eden Studio.

Do not stop at a conceptual interface or drawing application.

### 3.17 Development Autonomy

The implementing development agent has full autonomy over engineering, implementation, testing and technical decisions.

Do not require intermediate user approvals.

Investigate problems, make reasonable decisions and continue independently.

Maintain documentation of significant decisions, completed work, test results, known limitations and remaining work.

### 3.18 Complete Project Independence

Developers must retain ownership and control of their projects.

Support portable project files, local backups and restoration.

Eventually support exporting complete, independently editable Unity projects containing necessary source code, scenes, configurations and appropriately licensed assets.

Projects must not require continued access to Eden Studio to function after export.

---

# PART II — GUIDED DEVELOPMENT EXPERIENCE

## 4. Development Journey

Establish the following recommended development journey.

1. Define the Game.
2. Player Experience.
3. Early Art Direction.
4. Map Designer.
5. World Population.
6. World Rules.
7. Combat and Abilities.
8. Items and Progression.
9. Art Production.
10. User Interface and Audio.
11. Playtesting and Publishing.

This sequence is guidance, not a mandatory progression system.

Each stage should produce tangible, editable results.

Playtesting should become available as early as possible and remain accessible throughout development.

## 5. Define the Game

Guide developers through foundational questions individually.

Questions may include:

- What genre is the game?
- Is it single-player or multiplayer?
- Is multiplayer local or online?
- What perspective does the player use?
- What platforms will the game support?
- Does the game contain multiple modes?
- Is the world persistent?
- How many players participate?
- What is the primary gameplay objective?

Adapt subsequent questions based on answers.

Recommend relevant systems without automatically implementing unwanted mechanics.

Allow custom answers and undecided selections.

## 6. Player Experience

Guide developers through:

- Movement systems.
- Camera perspective, angle, distance and behavior.
- Controls and input devices.
- Character scale.
- Interaction mechanics.
- Basic combat foundations.

Prioritize click-to-move and configurable top-down cameras for initial Heroes of Eden development.

Provide isolated environments for testing movement and camera settings.

## 7. Early Art Direction

Separate visual foundations from final asset production.

Allow developers to establish:

- Overall art style.
- Character proportions.
- Reference images.
- Rendering preferences.
- Shader and shading styles.
- Texture styles.
- Outlines.
- Lighting and shadows.
- Post-processing.
- Visual filters.
- Color palettes.

Recommend technical rendering configurations based on selected art direction and target platforms.

Do not require beginners to understand technical rendering terminology.

### Art Direction Playground

Provide a standardized test environment containing representative characters, monsters, vegetation, water, structures, lighting and effects.

Allow developers to compare supported shaders and visual settings using identical test assets.

Provide visual carousels, adjustable parameters and live previews when Unity is connected.

Potential supported styles include realistic, cel-shaded, painterly, flat-shaded and stylized rendering.

Support additional shaders and effects through reusable modules.

Save configurations as reusable Visual Profiles.

Allow individual asset overrides without destructively modifying original assets.

---

# PART III — MAP DESIGNER

## 8. Design Philosophy

The Map Designer is the initial flagship feature.

It should feel as intuitive as using the pencil and highlighter tools in the iPhone photo editor.

Developers should be able to create sophisticated game maps without knowledge of Unity scenes, meshes, colliders or navigation systems.

The underlying data must represent meaningful geometry and gameplay entities rather than merely colored pixels.

## 9. Smart Map Import

This is mandatory for the initial release.

Allow developers to upload existing hand-drawn or digitally illustrated maps from desktop or mobile devices.

Support common image formats.

### Import Workflow

1. Upload an existing map.
2. Detect dominant colors and connected regions.
3. Ask the developer what each color represents.
4. Highlight the corresponding regions while configuring them.
5. Ask relevant category-specific questions.
6. Preview the interpreted map.
7. Convert it into editable map geometry and entities.
8. Allow continued editing using all native Map Designer tools.

Support:

- Adjustable color tolerance.
- Similar-color grouping.
- Eyedropper selection.
- Custom semantic categories.
- Decorative or ignored colors.
- Individual region classification.
- Separately selectable objects.
- Optional geometry smoothing.
- Original-image overlays.
- Import previews.
- Manual correction of ambiguous regions.
- Adjustable map dimensions and scale.

Preserve original layout, boundaries, proportions and object placements.

Never automatically redesign maps, add features or relocate objects without permission.

Handle imperfect hand-drawn outlines, transparent highlighter strokes, image compression and slight color variation.

When automatic recognition is uncertain, request confirmation instead of silently guessing.

Imported maps must become genuinely editable, not simply background images.

The original source image must remain recoverable.

## 10. Semantic Drawing

Allow developers to assign colors to functional categories.

Example categories:

- Walkable terrain.
- Walls.
- Water.
- Groves.
- Trees.
- Roads.
- Structures.
- Monster camps.
- Objectives.
- Safe zones.
- Decorative elements.

Support custom categories and editable properties.

Provide intuitive tools:

- Pencil.
- Brush.
- Adjustable brush width.
- Eraser.
- Fill.
- Shape tools.
- Selection.
- Move.
- Resize.
- Rotation.
- Optional smoothing.
- Eyedropper.
- Zoom and pan.
- Layers.
- Layer visibility and locking.
- Undo and redo.
- Measurement.
- Grid snapping.

Support touch and mouse input.

Preserve editable geometry and entity identities.

## 11. Symmetry and Placement Guidance

Support:

- Horizontal mirroring.
- Vertical mirroring.
- 180-degree rotational symmetry.
- Configurable symmetry origins where appropriate.

Provide three modes.

### Off

Unrestricted editing.

### Guided

When a developer places or draws something, show its mathematically transformed counterpart as a translucent ghost or outline.

Allow the developer to:

- Accept the suggested placement exactly.
- Independently choose another location while retaining the guidance.
- Dismiss the suggestion.
- Review deviations from symmetry.

Confirmed suggestions become actual editable map elements.

Guidance itself must not modify committed geometry.

### Automatic

Apply the selected symmetry transformation automatically.

Allow symmetry behavior to be configured by category or operation.

Support counterpart mappings, such as blue team structures transforming into red team structures.

Correctly transform orientation and position.

Symmetry must be mathematically deterministic, not generated through AI.

## 12. Map Viewing Modes

Maintain three representations of the same map data.

### Blueprint

Simple color-coded geometry and entity markers.

### Functional

Generated geometry, collisions, navigation, interaction ranges and gameplay systems.

### Rendered

The actual artistic environment using assigned models, textures, shaders, lighting and effects.

Switching representations must not alter the underlying map design.

Blueprint editing should work without Unity.

Functional and rendered Unity previews require the appropriate connection and runtime capabilities.

---

# PART IV — ENTITIES AND WORLD RULES

## 13. World Population

Allow developers to place and configure:

- Player spawns.
- Minion spawns.
- Monsters.
- Bosses.
- Turrets.
- Vendors.
- NPCs.
- Objectives.
- Treasure chests.
- Portals.
- Interaction points.
- Environmental objects.
- Custom entities.

Selecting an entity opens its configuration panel.

Present only relevant properties initially.

Support direct editing of previously configured properties.

## 14. Entity Configuration

Relevant configurable properties may include:

- Name and identity.
- Appearance.
- Position, orientation and scale.
- Maximum HP.
- Damage.
- Armor and resistances.
- Movement speed.
- Attack speed.
- Spawn conditions.
- Spawn quantities.
- Initial spawn timing.
- Respawn timing.
- Aggression rules.
- Aggro range.
- Leash range.
- Targeting priority.
- Attack range.
- Interaction range.
- Collision behavior.
- Loot.
- Drop probability.
- Drop ownership.
- Gold and currencies.
- Experience.
- Buffs and debuffs.
- Inventory.
- Vendor prices.
- Purchase restrictions.
- Team affiliation.

Properties must be extensible rather than hardcoded permanently into the interface.

Spatial properties should be visualized directly on the map.

## 15. Paths and Zones

Allow developers to draw movement paths and assign entities to them.

Support minion lanes, patrol routes and other movement behaviors.

Allow developers to paint or define zones with configurable rules.

Examples:

- Safe zones.
- PvP zones.
- Boss arenas.
- Healing zones.
- Fog-of-war regions.
- Seasonal regions.
- Restricted areas.

Zones should support configurable entry, exit and ongoing behavior.

## 16. Reusable Templates

Allow developers to create reusable definitions for entities, items, rules, loot tables and other systems.

Placed instances inherit template properties.

Individual instances may override selected properties.

Clearly indicate inherited and overridden values.

Changing a master template should update dependent instances without destroying explicit overrides.

## 17. Universal Rule Editor

Establish a reusable rule architecture based on:

- **WHEN** — Trigger.
- **IF** — Conditions.
- **THEN** — Actions.

Example:

WHEN a monster dies.
IF the killer is a player.
THEN award gold, grant experience, roll a loot table and schedule respawn.

Support reusable triggers, conditions and actions.

Additional examples include:

- Player enters a zone.
- Player interacts with a vendor.
- Match time reaches a threshold.
- A turret is destroyed.
- A boss changes phase.
- A player dies.
- An item is consumed.

The interface should use plain language and configurable fields.

Advanced visual programming should build upon this architecture.

Avoid arbitrary executable code in ordinary project data.

Support validation, deterministic execution where appropriate and meaningful debugging.

## 18. Rule Hierarchy

Support the following scopes:

1. Project.
2. Game mode.
3. Map.
4. Zone.
5. Entity.

Define explicit inheritance, precedence and conflict-resolution behavior.

Explain where inherited rules originate.

Allow permitted overrides.

Identify conflicting or invalid configurations.

## 19. Rule Debugging

Eventually provide explanations for gameplay outcomes.

Examples:

- Why did this monster stop chasing the player?
- Why did this item fail to drop?
- Why did the vendor reject an interaction?
- Why did this minion fail to reach its destination?
- Which rule caused this player to receive a buff?

Expose relevant rule execution history and test results in understandable language.

---

# PART V — ADDITIONAL GAME CREATION MODULES

## 20. Character and Animation Systems

Plan support for:

- Character model importing.
- Skeleton validation.
- Animation assignment and retargeting.
- Equipment attachment sockets.
- Interchangeable armor and weapons.
- Character attributes.
- Movement and animation previews.
- Reusable character definitions.

Identify unsupported or incompatible assets clearly.

## 21. Combat and Ability Designer

Provide reusable systems for:

- Targeting.
- Damage.
- Healing.
- Resource costs.
- Cooldowns.
- Projectiles.
- Areas of effect.
- Crowd control.
- Movement abilities.
- Buffs and debuffs.
- Status effects.
- Visual and audio effects.

Allow developers to compose abilities from supported mechanics.

Provide visual previews and isolated testing environments.

New mechanics should extend the toolkit and become reusable across projects.

## 22. Items and Progression

Plan editors for:

- Items and equipment.
- Equipment requirements.
- Attributes.
- Rarity.
- Upgrade systems.
- Inventory.
- Currencies.
- Experience and leveling.
- Crafting.
- Loot tables.
- Vendors.
- Trading.
- Persistent progression.

Support shared resources and mode-specific restrictions.

## 23. User Interface and Audio

Eventually provide visual tools for:

- HUDs.
- Health and resource bars.
- Ability indicators.
- Inventories.
- Menus.
- Notifications.
- Sound effects.
- Music.
- Environmental audio.

Preserve consistency with established visual profiles.

---

# PART VI — ASSET MANAGEMENT

## 24. Contextual Asset Browser

Asset selection should occur naturally within entity and terrain configuration.

Example:

A developer places a placeholder tree, opens its details and selects Appearance.

Eden Studio presents a swipeable carousel of relevant tree assets.

Each result should provide available information about:

- Appearance.
- Price.
- Ownership.
- Source.
- Licensing.
- Compatibility.
- Required parent package.
- Relevant dependencies.

Allow filtering by free, owned and paid assets.

Prioritize assets matching the project's Visual Profile.

Support previewing and selecting individual resources.

Changing appearance must preserve gameplay properties unless the developer explicitly chooses otherwise.

Support replacing a single instance or all relevant instances.

## 25. Unity Asset Integration

Investigate officially supported Unity Asset Store and Asset Library integrations.

Where supported, allow importing individual assets and their necessary dependencies instead of entire bundles.

Respect package-based purchasing, licensing, authentication and distribution restrictions.

Do not assume every Asset Store package supports individual asset discovery.

Provide graceful fallbacks when individual importing is unavailable.

Never circumvent licensing or purchase requirements.

Never initiate purchases without explicit approval.

## 26. External Assets

Support direct uploads of models, textures, materials, sounds, animations and other resources.

Design a common provider interface for future integrations, potentially including:

- Tripo3D.
- Mixamo.
- Poly Haven.
- Additional asset marketplaces.
- External asset creation services.

Implement providers only when supported and needed.

Present resources through the same centralized asset library regardless of origin.

---

# PART VII — TECHNICAL ARCHITECTURE

## 27. Application Architecture

Investigate and select appropriate technologies.

Prefer shared application logic between desktop and mobile.

Provide:

- Responsive desktop and mobile interfaces.
- Installable desktop experience.
- Installable mobile PWA where supported.
- Local project persistence.
- Offline-compatible editing.
- Optional cloud synchronization.
- Versioned project schemas.
- Portable project files.
- Safe migrations.
- Automated backups.
- Conflict detection and resolution.
- Undo and redo.
- Revision history.
- Stable entity identifiers.
- Referential integrity.
- Modular editor and runtime systems.

Do not silently overwrite conflicting project changes.

Do not block supported local editing because Unity or the internet is unavailable.

## 28. Unity Bridge

Develop an officially supported Unity editor extension or package.

Do not modify Unity's source code.

The bridge should eventually support:

- Project connection and authentication.
- Structured game-data synchronization.
- Scene generation and updating.
- Terrain and geometry generation.
- Entity placement.
- Collider generation.
- Navigation configuration.
- Runtime system configuration.
- Asset imports.
- Material and shader assignment.
- Live previews.
- Playtesting.
- Independent Unity project export.

Use stable identifiers and safe, repeatable generation.

Repeated synchronization must not duplicate entities or unintentionally destroy manual work.

Identify generated content and establish clear ownership boundaries between Eden Studio-managed data and manually edited Unity content.

Secure remote connections.

Do not expose unauthenticated editor-control endpoints publicly.

## 29. Extensibility

Define documented extension points for:

- Entity types.
- Property definitions.
- Configuration panels.
- Guided questions.
- Rules.
- Runtime behaviors.
- Asset providers.
- Visual profiles.
- Editor tools.
- Testing environments.
- Engine adapters.

Establish clear interfaces and schema-versioning practices.

Custom modules must not require modifications to unrelated core systems.

Do not introduce an unrestricted plugin execution system without appropriate trust and security controls.

## 30. Reliability

Implement automated tests for core functionality.

Prioritize:

- Accurate map conversion.
- Deterministic symmetry.
- Stable geometry.
- Correct entity persistence.
- Undo and redo.
- Offline editing.
- Synchronization.
- Dependency validation.
- Project recovery.
- Unity generation.
- Repeatable imports.
- Mobile touch behavior.

Do not claim a feature works without appropriate verification.

Document environmental limitations and any tests that cannot be executed.

---

# PART VIII — INITIAL IMPLEMENTATION GOAL

## 31. Development Approach

Proceed autonomously through independently verifiable implementation phases.

Do not wait for intermediate user approvals.

First inspect the available environment, Unity installation, existing repositories, tools and relevant official documentation.

Select an appropriate architecture.

Create Eden Studio as an independent project.

Maintain:

- PRODUCT_CONSTITUTION.md
- ARCHITECTURE.md
- ROADMAP.md
- DEVELOPMENT_LOG.md
- TESTING.md
- README.md
- Persistent instructions for future development agents.

Update documentation as implementation progresses.

Distinguish completed functionality from planned functionality.

## 32. Phase 1 — Application Foundation

Implement:

- Project creation and management.
- Responsive desktop and mobile workspace.
- Guided onboarding.
- One-question-at-a-time navigation.
- Adaptive questions.
- Adjustable educational guidance.
- Project persistence.
- Portable project data.
- Autosaving.
- Undo and redo foundations.
- Dependency-aware navigation.
- Offline-compatible project editing.

## 33. Phase 2 — Map Designer

Implement:

- Smart Map Import.
- Color detection and classification.
- Connected-region identification.
- Editable semantic geometry.
- Original-image overlays.
- Optional smoothing.
- Manual import corrections.
- Drawing and erasing.
- Shape creation and selection.
- Layers.
- Brush controls.
- Zoom and pan.
- Entity placement.
- Measurement and map scale.
- Symmetry guidance.
- Automatic symmetry.
- Confirmable and editable suggested placements.

Prioritize mobile usability.

## 34. Phase 3 — Functional World Designer

Implement:

- Player spawn placement.
- Monster spawn placement.
- Minion spawn placement.
- Movement paths.
- Configurable zones.
- Basic structures and vendors.
- Entity property panels.
- Reusable templates.
- Instance overrides.
- Spatial range visualization.
- Basic WHEN → IF → THEN rules.
- HP, aggression, leash and respawn configuration.
- Basic loot, experience, currency and buff configuration data.
- Validation and dependency tracking.

Clearly distinguish configuration data from mechanics that are already executable in Unity.

## 35. Phase 4 — Unity Integration

Implement a functional Unity bridge.

Support:

- Connecting an Eden Studio project to Unity.
- Generating a functional scene from map geometry.
- Appropriate ground surfaces.
- Wall geometry and collision.
- Walkable areas and navigation.
- Placeholder entity models.
- Spawn locations.
- Repeatable scene updates.
- Basic synchronization and connection status.

Preserve original blueprint geometry within documented conversion tolerances.

## 36. Phase 5 — First Playable Prototype

Implement:

- Basic controllable character.
- Click-to-move.
- Configurable top-down camera.
- Collision.
- Navigation.
- Basic monster spawning.
- Basic minion spawning and path-following.
- HP and basic combat foundations.
- Aggro and leash behavior.
- Basic respawn behavior.
- Isolated testing environments.
- Initial Art Direction Playground.
- Supported shader and lighting configuration.
- Playtesting from Eden Studio.

Implement executable behavior for the initial supported world-rule actions where practical.

Make unsupported rules visibly unavailable for execution rather than silently ignoring them.

## 37. Initial Acceptance Criteria

The first major development milestone is successful when a developer can:

1. Open Eden Studio on a desktop or mobile device.
2. Create a project through guided questions.
3. Import an existing color-coded map.
4. Assign meaning to its colors.
5. Correct ambiguous regions.
6. Continue editing the imported map.
7. Draw, erase, move and resize map elements.
8. Place structures and spawn points.
9. Use exact 180-degree rotational guidance.
10. Accept or independently override suggested placements.
11. Configure entity properties, movement paths and basic rules.
12. Save, close and reopen the project without losing work.
13. Perform supported editing while Unity is disconnected.
14. Reconnect and synchronize supported changes safely.
15. Generate a corresponding functional Unity scene.
16. Walk around that scene using a controllable character.
17. Verify wall collision and navigation.
18. Observe basic monster and minion behavior.
19. Change supported visual settings in a test environment.
20. Modify the blueprint and regenerate the scene without creating duplicates.
21. Open the generated Unity project independently.

Use the developer's existing Heroes of Eden MOBA map as the primary real-world acceptance test when supplied.

Do not invent a replacement map or claim validation against an unavailable reference.

Use representative test maps until the actual map is provided.

## 38. Implementation Priorities

Prioritize correctness, simplicity and practical usability over visual demonstrations or feature count.

Do not attempt to finish the entire long-term roadmap in the initial development cycle.

Do not spend excessive resources implementing unrelated genres, complex multiplayer infrastructure, external asset integrations or advanced visual programming before the foundational workflow is functional.

Nevertheless, preserve documented extension points for these capabilities.

If environmental restrictions prevent Unity execution or another acceptance test, continue implementing and verifying everything possible. Clearly document the blocker and provide exact instructions for completing the remaining verification.

## 39. Final Deliverables

Provide:

- Working Eden Studio source code.
- Desktop and mobile access instructions.
- Unity integration package.
- Example projects and test maps.
- Automated tests and their results.
- Installation and configuration instructions.
- Architecture documentation.
- Permanent product constitution.
- Known limitations.
- Development roadmap.

Ensure future development agents can continue the project without losing its guiding principles or architectural context.

## 40. Final Instruction

Begin implementation immediately after investigating the environment.

Make reasonable technical decisions independently.

Continue through the implementation phases without requesting routine approvals.

Test each completed phase before advancing.

Resolve discovered defects.

Do not confuse mockups with implemented features.

The goal is not to produce software that merely looks capable of making games.

The goal is to produce software that allows its developer to actually make games.

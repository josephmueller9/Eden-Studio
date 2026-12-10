# Eden Studio — Product Constitution

These are the permanent rules of Eden Studio. They are copied word for word from Part I (sections 2–3) of
`MASTER_SPEC.md`, and the two must stay identical: `npm test` fails if they differ. Change them only
through a deliberate product decision recorded in `DEVELOPMENT_LOG.md`, never as a side effect of
implementation work. `CLAUDE.md` summarizes them as 15 non-negotiable rules for development agents.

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

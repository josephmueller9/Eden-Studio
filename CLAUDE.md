# Eden Studio — Instructions for Development Agents

Eden Studio is a guided, low-code game development platform. The developer stays the creative authority; Eden Studio supplies tools, teaching and reusable systems. It is not an AI game generator. Heroes of Eden (an MMORPG/MOBA) is the first real-world test project, but Eden Studio stays general-purpose.

## Source of truth

- `MASTER_SPEC.md` is the full product specification and the initial milestone goal. Read it before starting significant work.
- Part I of `MASTER_SPEC.md` (sections 2–3) is the permanent product constitution. Every change must comply with it. Once `PRODUCT_CONSTITUTION.md` exists, it carries the same rules; keep the two consistent.
- Do not weaken or remove constitutional rules on your own. If one conflicts with a technical reality, record the conflict in `DEVELOPMENT_LOG.md` and choose the option closest to the rule.

## Non-negotiable rules

1. **Projects begin empty.** Recommend systems; never add unrequested gameplay mechanics.
2. **No mechanic without configuration.** Every gameplay mechanic must be configurable without code, and built as a reusable toolkit piece rather than Heroes-of-Eden-only code.
3. **AI is optional.** Core editing works with no AI or external AI API. AI-proposed changes need explicit approval, with preview, diff and reject.
4. **Offline first.** Blueprint and configuration editing must work without Unity or the internet. Never silently overwrite conflicting changes.
5. **Unity first, portable data.** Unity is the only engine for now. Keep game-design data in documented, versioned, engine-independent formats. Use stable IDs, and make Unity generation repeatable with no duplicates and no destruction of manual work.
6. **Deterministic symmetry.** Symmetry is pure math, never AI. Guided-mode ghosts never modify committed geometry.
7. **Smart Map Import preserves the map.** Never redesign, add or relocate. Ask when unsure. The source image stays recoverable. The result is editable geometry, not a background image.
8. **Progressive disclosure.** One question at a time, adaptive, three guidance levels (Minimal / Standard (default) / Detailed). Critical warnings are always shown.
9. **Impact-aware editing.** Undo/redo, snapshots and revision history. Show what is affected before a disruptive change.
10. **Developers own their projects.** Portable files, local backups, and eventually exports that run without Eden Studio.
11. **Mobile is a first-class layout**, not a shrunken desktop editor.
12. **No unrestricted plugin execution** and no arbitrary executable code in project data.
13. **Never initiate purchases** or circumvent asset licensing.
14. **Honesty.** Never present a mockup or incomplete feature as working. Do not claim a feature works without verification. Mark rules that cannot execute yet as visibly unavailable.
15. **No regressions.** Every system is independently testable, and the tests must pass before work moves on.

## Working style

- Full engineering autonomy. Do not stop for routine approvals. Investigate, decide, continue.
- Work in independently verifiable phases (MASTER_SPEC.md §32–36), and test each phase before advancing.
- Prefer simplicity, correctness and real usability over feature count or visual polish. Avoid unnecessary dependencies and vendor lock-in.
- If the environment blocks something (for example, Unity is not installed), finish everything else and document the blocker with exact steps for completing verification.
- Use the developer's real Heroes of Eden map for acceptance when it is supplied. Never invent a replacement or claim validation against it before then.

## Documentation to maintain

Keep these files current as you work, separating done from planned:

- `PRODUCT_CONSTITUTION.md`
- `ARCHITECTURE.md`
- `ROADMAP.md`
- `DEVELOPMENT_LOG.md`, covering decisions, completed work and blockers
- `TESTING.md`, covering how to run tests, results and tests that cannot run here
- `README.md`, covering install, desktop/mobile access and Unity setup

## Before finishing any change

- Run `npm run typecheck`, `npm test`, `npm run test:e2e` and, when anything under `packages/core/src/sim`, `packages/core/src/build.ts` or `unity/` changed, `npm run unity:check`. All must pass (rule 15).
- The browser simulation (`packages/core/src/sim`) and its C# port (`unity/com.edenstudio.bridge/Runtime/Core`) must stay identical: change both, then let the parity check prove it.
- New files in the Unity package need `.meta` files: `npm run unity:meta`. Each MonoBehaviour/EditorWindow lives in a file of the same name.
- The build manifest must stay readable by Unity's `JsonUtility` (no `null`, no nested arrays).
- If the project schema or a generator changes, regenerate `examples/projects/moba-example.eden.json` with `node tools/generate-example-project.mjs`.
- Record decisions, fixes and blockers in `DEVELOPMENT_LOG.md`; update `TESTING.md` when tests or acceptance status change.

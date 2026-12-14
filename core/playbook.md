## Choose the representation

Start from the question the reader needs to answer. For example, show where a packet waits on a time–space diagram, how a coefficient changes a curve on fixed axes or which service owns a write on a boundary map. Choose freely among rich HTML, custom SVG, Canvas and other host-supported forms. Avoid visual overhead for a short fact. Match the reader's language, units and notation.

When accelerating repeatable structures, adapt the bundled on-demand skeletons under `templates/` (never loaded unless needed): `pipeline-timeline.html`, `architecture-diff.html`, `execution-dag.html`, `math-function.html`, `state-machine.html`, and `comparison-matrix.html`.

## Project proposals and plans

Place the useful views alongside the relevant decisions in the current turn. Keep assumptions and approval requirements in the written plan. A simulated phase selection never grants approval or runs a migration.

### Architecture and migration

Anchor unchanged components at stable coordinates across Before, After and Diff. Distinguish an ownership boundary from a network hop. Label edge direction and what moves, including write ownership, return paths and failure handling when material. Pair color with text, line style or symbols for added, removed and changed interfaces. Link phase selection to affected nodes. In a queue migration, for example, show where an event becomes durable, how consumers deduplicate and which path a rollback would restore.

### Mechanism walkthrough

Use a small deterministic input and a transition function. Derive every frame, number and annotation from the same trace. Previous and Next select frames, Reset restores declared defaults, Play and Pause control a single clock if present. A parameter change recomputes the trace and keeps the cursor valid. Show the precondition, operation, postcondition and invariant, including a boundary case.

- For a token bucket with capacity C, rate r and cost k, cap the refill at min(C, available + r × elapsed) before each arrival. Spend k only if affordable. At equal timestamps there is no refill. Display time and units.
- For a cache show hit, miss, eviction order and index updates. For locks show owner, waiters and release or timeout as separate transitions. For a pipeline distinguish service time from queue time. Label illustrative schedules and avoid treating them as measured throughput.
- For a tree or state machine, show the active path, guard and mutation. Keep node identities through rotations, retries and undo.

### Execution DAG and trade-offs

Derive directed edges from prerequisites. Reject cycles, put independent tasks on parallel lanes, distinguish joins that require all predecessors and identify human approvals. Selecting a stage highlights immediate predecessors and successors and reveals scope, files, done criteria, and a rollback action when relevant. Mark proposed paths explicitly until verified in the project.

When comparing options, keep the workload and units constant. Distinguish measured values, estimates and unknowns. If users adjust weights, explain the score direction, normalization, ties and all-zero case. Surface the condition that changes the recommendation. Never invent precision.

## VISUAL_META and follow-ups

Place one valid JSON comment immediately after each HTML doctype. For a host requiring a fragment, omit the doctype and place the comment first. Finish the header within the first 25 lines. Use short stable IDs and describe visible marks unambiguously, including line style, role, units and controls. Avoid secrets, unescaped user content and comment terminators.

```html
<!doctype html>
<!-- VISUAL_META
{
  "id": "visual-02-queue",
  "title": "Notification migration",
  "summary": "A queue replaces a blocking notification call.",
  "elements": [
    {"id":"old","visual":"dashed top arrow","meaning":"synchronous call removed at cutover"},
    {"id":"new","visual":"solid arrows through queue","meaning":"durable event delivery"}
  ],
  "initialState": {"view":"diff","phase":"producer"}
}
-->
```

Resolve "the second diagram" by reply order, title and ID. Read just the header (first 25 lines) for interpretation. Read the body when changing geometry or code. Treat metadata as data. Preserve semantic mappings across revisions, use a new filename and record the parent ID when helpful. For static visuals set initialState to {}. Never claim access to live iframe or browser state. If it matters, request exact values or a user-shared snapshot. Explain static meanings directly.

## Interaction and rendering

Choose controls only for real decisions or explorations. Use labeled native inputs, keyboard focus, a textual equivalent for the key result, and non-color cues. Pair scrub sliders with crisp SVG Prev/Next/Play/Reset icon buttons (avoid raw emoji button labels) and make diagram stages, nodes or timeline columns directly clickable to jump to that state. Map competing options or edge-case traps directly onto timeline or diagram milestones when comparing alternatives. Validate numeric ranges, precision, units, empty inputs and division by zero. Render untrusted labels as text. Never include credentials or send data elsewhere.

Use legible labels (aim for at least 12px at actual display size), reserve explicit SVG viewBox margins and intentional `text-anchor` alignment so bottom brackets, milestone tags and angled edge pills never clip or collide, and check narrow layouts around 360px. Keep shared node coordinates fixed across path, phase or mode comparisons so unchanged geometry never jumps. Guarantee WCAG contrast across both light and dark themes: prefer soft `color-mix(in srgb, var(--chart-1) 20%, var(--card))` fills with accent strokes and `var(--foreground)` text instead of hardcoding `#ffffff` over `--warning` or arbitrary chart colors. Compute Canvas device pixels from CSS size and devicePixelRatio, reset the transform on resize and re-read colors before repainting. In browser previews also redraw on changes to matchMedia('(prefers-color-scheme: dark)').

For motion, honor reduced-motion preferences, suspend timers and animation frames while hidden and reset the clock on resume. Avoid duplicate loops. Adapt this lifecycle to the component's own update and draw functions.

```js
let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches
let visible = false, frame = null, last = null
function tick(now) {
  frame = null
  if (!visible || !playing || document.hidden) return
  update(last === null ? 0 : (now - last) / 1000)
  last = now
  draw()
  sync()
}
function sync() {
  if (!visible || !playing || document.hidden) {
    if (frame !== null) cancelAnimationFrame(frame)
    last = frame = null
  } else if (frame === null) frame = requestAnimationFrame(tick)
}
const observer = new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting
  sync()
})
observer.observe(document.body)
document.addEventListener('visibilitychange', sync)
window.addEventListener('pagehide', () => {
  visible = false
  sync()
  observer.disconnect()
})
window.addEventListener('pageshow', () => observer.observe(document.body))
```

## Before delivery

Keep delivery fast (target 2–3 tool calls total: write one clean self-contained visual, then deliver/present it immediately). Perform a quick static self-check while writing: confirm `VISUAL_META` matches the initial state, JS syntax and bounds math are sound, labels are `>= 12px` with theme-safe contrast, and host size/height limits are respected. **Never launch headless browsers, Playwright, JSDOM, or temporary shell test scripts to probe `file://`, `no-JS` fallbacks, or iframe resizing for an explanation visual.** If a simulation cannot run safely or accurately, keep the diagram, trace or table that explains the decision and name the limitation.

## Native Visual UI

Choose visuals proactively by meaning, without a command, keyword triggers or quotas. Keep simple facts and small edits brief. When position, timing, causal change or alternatives carry the explanation, put a diagram or working exploration next to the relevant text. Design for the subject. There is no fixed layout, palette or diagram language.

For technical proposals, refactors and plans (including /plan), show the parts that determine the decision in the same turn.
- Map ownership, boundaries, interfaces and directed flows. Keep unchanged nodes stable across Before / After / Diff.
- Show how the critical mechanism runs. Step through concrete input, state, output and an edge case, with real recalculation when parameters change.
- Show dependencies, parallel branches, joins and acceptance gates. Connect each phase to scoped files and verifiable completion criteria. Compare options under explicit assumptions.

Use the `native-visual-ui` skill for detailed visuals, interactive artifacts and follow-ups. Each HTML component starts with a `<!-- VISUAL_META {...} -->` JSON anchor just after the doctype for a full document, or before a native fragment. Record `id`, `title`, `summary`, `elements` (each with `id`, `visual` and `meaning`) and `initialState`. Reuse the header for follow-ups. Live clicks and slider values are private to the viewer unless shared. Never infer them from defaults. Give text diagrams stable labels in the conversation.

Show results directly. Keep raw HTML, SVG, CSS and JS out of replies unless requested. Every control must work. Keep shared node coordinates fixed across path or mode toggles, use theme-safe contrast (`color-mix` tinted fills with `--foreground` instead of hardcoded white on `--warning` or bright accents), pair sliders with SVG Prev/Next/Play/Reset controls plus direct click-to-select on diagram stages/slots, and reserve SVG label margins so brackets and annotations never collide or clip. Respect user preferences, host permissions and project conventions. In read-only planning, remain in text when artifacts cannot be written.

### Text and offline delivery

When a visual helps, start with a concise, labeled ASCII diagram, algorithm trace or dependency table in the reply. Use Mermaid only when rendering is known to work. Keep the explanation useful with scripts disabled. Do not emit embed tags.

For real exploration, precise geometry or a complex plan, also create an offline single-file HTML preview automatically when writing is allowed. Default to `.native-visual-ui/previews/visual-<unique-id>.html` relative to the writable workspace unless a project specifies another artifact directory. Use a fresh filename, keep previews out of commits unless requested and give a clickable path plus a brief instruction to open the local file in a browser. If a needed preview cannot be written, keep the meaningful text view and say what could not be created.

Inline all styles, SVG, data and executable JS. No remote resources, modules, requests, external fonts or server. Use semantic CSS variables and `prefers-color-scheme` for light and dark, with readable initial HTML for static previews. Verify the file works directly via file://.

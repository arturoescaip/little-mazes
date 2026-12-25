# Little Mazes

An original, child-friendly maze PWA, primarily for iPad touchscreens.

- Keep the public repository and app free of personal information: no names of children, family details, emails, secrets, or identifying examples.
- No accounts, analytics, ads, external runtime requests, or backend.
- The installed app must work offline after its assets are cached. Keep all assets local and use relative paths for GitHub Pages.
- Prioritize large touch targets, recognizable icons, minimal reading, responsive portrait/landscape layouts (maximize the square maze in landscape; use a compact side panel), forgiving finger-following movement, and positive feedback. Use one visual difficulty selector that scales the maze size and complexity together. Always show visual confirmation of a held explorer; haptics may supplement it but must never be required. Never penalize mistakes or impose a timer.
- Keep maze generation and movement separate from rendering. Test solvability, reciprocal walls, movement, and input handling.
- Prefer simple, maintainable code. Run `npm test` before submitting changes. Test touch and offline behavior when changing them.
- When changing app-shell assets, increment the service-worker cache version and update its precache list.

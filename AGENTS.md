# Little Mazes

An original, child-friendly maze PWA, primarily for iPad touchscreens.

- Keep the public repository and app free of personal information: no names of children, family details, emails, secrets, or identifying examples.
- No accounts, analytics, ads, external runtime requests, or backend.
- The installed app must work offline after its assets are cached. Keep all assets local and use relative paths for GitHub Pages.
- Prioritize large touch targets, recognizable icons, minimal reading, responsive portrait/landscape layouts (square portrait mazes, wide rectangular landscape mazes with square cells, and a compact single-row landscape toolbar), forgiving finger-following movement with local open-corner assistance (no wall crossing or maze-solving detours), and positive feedback. Use minus/plus controls and a visual difficulty indicator that scale maze size and complexity together. Preserve exact progress for each difficulty and orientation in local storage; switching levels or rotating cannot reset another maze. Keep a generous screen-space touch target around the explorer independent of its drawn size, with no jump when grabbed off-center. Suppress native text selection, callouts and accidental multi-touch gestures on the game surface. Keep an active drag owned by one pointer and ignore other contacts; interrupted drags must release safely. Always show visual confirmation of a held explorer; haptics may supplement it but must never be required. Keep the hint control wide, centered, and separated from the other controls, allowing a second toolbar row on narrow portrait screens. Offer optional, short visual route hints and gently suggest the hint control when the player appears stuck; never reveal the answer automatically, penalize mistakes, or impose a timer.
- Keep maze generation and movement separate from rendering. Test solvability, reciprocal walls, movement, and input handling.
- Prefer simple, maintainable code. Run `npm test` before submitting changes. Test touch and offline behavior when changing them.
- When changing app-shell assets, increment the service-worker cache version and update its precache list.

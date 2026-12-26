# Little Mazes

A small, original maze game for kids that runs in a browser or as an installed iPad web app.

## Play

Drag your explorer smoothly with your finger through the maze to the gold star. The explorer slides along walls without crossing them. If the finger gets ahead at a nearby open corner, a centerline assist guides the explorer around the bend and catches up; small errors at corridor edges are also tolerated. The assist never follows a route with multiple turns or a closed passage. The trail disappears when you backtrack. Generate a new maze whenever you like, or restart the same maze. Use the minus and plus icons to move between five difficulty levels; the indicator shows the current level. The portrait maze is square (5×5, 7×7, 9×9, 12×12, or 16×16) and fits the available screen width and height; landscape adds columns to make a wide rectangular maze without stretching cells. The reset and shuffle icons restart or generate a new maze, respectively. On a computer, focus the maze and use the arrow keys. The wide, centered lightbulb is separated from the difficulty and reset/shuffle buttons (below the maze in portrait, between control groups in landscape). It shows a gold dotted hint for up to the next four cells on the correct route, including backtracking from a dead end; tap again to hide it. A second finger can tap the lightbulb even while the explorer is held. It gently glows after repeated blocked movement (~6.5 seconds), wandering (~12 seconds without a new closest point), or a longer pause without getting closer (~18 seconds). Suggestions never reveal a path unless requested, penalize the score, or reset progress.

Difficulty selects among candidate mazes based on solution length, turns, and wrong-turn branches. The five levels use progressively larger, more complex mazes. Difficulty is a heuristic, not a fixed rating. Mazes are generated entirely on the device. The chosen difficulty, completed-maze count, and every level’s exact maze, explorer position, and trail stay in local browser storage. Portrait and landscape have independent saved mazes per level, so rotation never discards progress. Switching levels resumes the appropriate saved maze; reset and shuffle only affect the current maze. A highlighted explorer and touch marker show when it is being dragged. Touch selection extends at least 36 CSS pixels around the explorer (a 72-pixel-wide target), even on hard mazes. Grabbing nearby rather than directly on the explorer preserves the initial finger offset to prevent jumps. Native webpage selection and long-press menus are disabled. The first successful grab owns the explorer until release or cancellation; additional touches cannot move it or activate destructive toolbar controls (a separate deliberate hint tap is allowed), and pointer capture loss has a document-level fallback. Haptics are optional and used only where the device/browser supports them. Each newly solved maze earns a star and a short, full-screen confetti celebration rendered on a single capped-resolution canvas; it never blocks the next-maze button, does not replay for a saved completed maze, and respects Reduce Motion.

The small version label below the gear identifies the loaded release. The gear opens a settings panel with separate sound and animation toggles. Both are enabled by default and remembered locally. The explorer blinks occasionally, looks in its movement direction, gently reacts to grabs, releases and blocked movement, and celebrates wins beside the star. Hints sparkle briefly. Quiet synthesized pop, plop and hint effects play only after interaction. A short, original cheer-and-applause clip accompanies the win celebration, with a chime fallback if audio decoding is unavailable; no soundtrack or wall/movement sounds. All sound assets are cached for offline play. Muting or reducing motion never removes the held-explorer halo, hints, or win reward. Device Reduce Motion takes priority over the animation setting.

Collect optional faceted gems by entering their cells. Each maze has randomized colors (including slightly more common pink) and placement; at least one appears on the solution route when possible, with optional gems in side branches. Small, medium and large levels have 1–2, 2–3 and 3–5 gems respectively. Every color is worth one gem, and the collection bar preserves the actual colors and order. The first three gems unlock a random new explorer; later unlocks take five gems each. Three explorers are available to start and nine more can be discovered, without duplicates. Tap the current explorer to choose an unlocked character. Unlocks are revealed when a maze is finished, and the child can keep the current explorer or play as the new one. Gems are optional, never lost by restarting or changing levels, and cannot be collected twice on the same maze. The collection and remaining gems are saved together on the device, along with existing maze progress. There are no purchases or timers. The gold star is still the finish and the solved-maze score is separate from gems. Gem pickup gives a short local chime and sparkle respecting the existing sound and motion preferences.

### Resetting progress

Open Settings → Progress. **Reset collection** removes accumulated gems, unlocked characters and pending rewards, restores the original explorer, and puts fresh gems in unfinished mazes without changing any maze layout, position, completion, score or difficulty. **Reset all game progress** returns to an entirely fresh level-1 game and clears both orientation saves. Either reset needs a separate confirmation; Cancel or closing settings leaves progress untouched. Sound and animation preferences and offline assets are retained. Settings use written explanations for adults.

### Responsive layouts

On roomy portrait screens, the square maze uses the full available width with larger controls. In landscape, the collection and toolbar share a single row whenever there is enough safe content width, maximizing maze height even with browser chrome. Newly generated landscape mazes size to the settled playing area; existing mazes retain their exact geometry and progress. Layout rules depend on available screen dimensions, not device detection. Primary viewport checks are 430×932 (phone) and 744×1133 (tablet), their landscape equivalents, and shorter browser-window variants.

## Development

The browser app has no third-party runtime dependencies. Use Node.js 22+ and Python 3. TypeScript is a development dependency, installed from the lockfile.

```sh
npm ci
npm test
npm start
```

### Regression testing

```sh
npm ci
npx playwright install chromium webkit
npm run test:all
```

- `npm test`: compiles strict TypeScript and runs the native Node test suite.
- `npm run test:browser`: tests the existing `dist/` artifact, on Chromium and WebKit; run `npm test` first.
- `BROWSER=chromium npm run test:browser`: run just one engine.
- `npm run test:layout`: rebuild and run the original browser layout suite alone (defaults to WebKit).
- `npm run test:visual:update`: explicitly regenerate Chromium visual references after an intentional visual change. Review diffs and commit only approved reference images. This never runs in CI.

The required browser suite retains the original checks and adds all five difficulties across phone/iPad, both orientations, browser-chrome heights, safe insets and smaller viewports. It checks independent maximum-fit geometry, square cells, painted pixels, tap controls, continuous drag, multi-contact input in Chromium, all ten saved mazes, partial storage failure, offline gameplay, and a real pre-TypeScript release upgrade (including an interrupted installation). Chromium checks 13 reference screenshots; WebKit runs the corresponding structural and painted-pixel checks without cross-engine screenshot comparison. Failures save screenshots/traces under ignored `test-results/`. Playwright, pixelmatch and PNG decoding are pinned development dependencies only.

Offline tests deny all server requests (the browser HTTP cache is disabled). Chromium also uses Playwright's network-offline emulation; headless WebKit exercises the active service worker with an unreachable app origin instead, because its offline emulation can abort navigation before a service worker handles it. WebKit emulation does not substitute for real iOS Safari/PWA touch, browser chrome, safe-area and audio checks. Chromium's CDP can inject multiple native touch contacts; WebKit exercises browser taps and pointer/cancellation paths instead. Test sounds with a real device periodically.

Open http://localhost:8000. The build compiles the TypeScript app and service worker into JavaScript and copies static assets to the ignored `dist/` directory. `npm run typecheck` checks all TypeScript modules without emitting files, and `npm test` checks the built application. The service worker runs on localhost or HTTPS. For changes to cached assets, increment the cache version inside `sw.ts`; reload the app after the new worker has downloaded its cache to load the updated version.

## Deploy to GitHub Pages

The repository's **Settings → Pages** source should remain **GitHub Actions**. The checked-in workflow compiles once, runs Node and required Chromium/WebKit regression tests on pull requests and main, and uploads/deploys the exact tested `dist/` artifact only when all checks pass. No additional manual deployment steps. No generated files need to be committed. The existing URL and storage keys are unchanged. All app URLs are relative, so the app works under a repository subpath.

### TypeScript migration

All browser application source, including the service worker, uses strict TypeScript. There is no bundler and no third-party runtime dependency. The browser app uses native ES module imports (write the emitted `.js` extension in source imports); the classic service worker is compiled separately using the Web Worker types. The current Node test runner exercises the emitted JavaScript in `dist/`. Plain TypeScript and Node's built-in test runner are sufficient for this unbundled PWA; no Vite or Vitest is needed.

Prefer modules and pure functions for calculations, explicit dependencies (e.g. injected randomness or frame scheduling), readonly value contracts, discriminated unions where useful, and composition. Retain classes only when they encapsulate meaningful state or lifecycle; avoid inheritance and unnecessary abstractions. Validate browser storage at runtime: types alone do not validate serialized data. Do not change save formats or cached asset URLs as part of a type-only refactor.

## Install and verify offline on iPad

1. Open the published HTTPS page in Safari while online.
2. Use Share → Add to Home Screen to install it.
3. Launch the app from its new icon while connected, and open the gear menu and wait for “Ready for offline play”.
4. Enable Airplane Mode, turn Wi-Fi off, quit and relaunch the app, and generate a few mazes.

A first online launch is required. If iPadOS clears website data (such as due to storage pressure), open the app online again to restore the cache.

## Project layout

- `maze.ts`: generation, solvability helpers, movement and pointer collision logic.
- `app.ts`: composition root; assembles the session, input, viewport, views, and persistence, and coordinates feedback.
- `game-session.ts`: owns current maze, saved mazes by level and orientation, preferences, score and collection; exposes read-only views and explicit operations. Injected storage functions and randomness enable tests without a browser.
- `input.ts`: pointer ownership, touch/keyboard movement and compatibility-click protections; sends movement through the session and emits feedback callbacks.
- `board-view.ts`: board and independent explorer rendering, visual effects and animation scheduling.
- `hint-ui.ts`: transient hint route, suggestion timing and button state.
- `collection-ui.ts`, `settings.ts`: dialog rendering, focus, confirmation and interaction. Session operations own changes to progress.
- `renderer.ts`: canvas rendering with explicit read-only game inputs.
- `storage.ts`: preference/progress validation and persistence using an injectable storage provider.
- `dom.ts`: required element and canvas-context lookups.
- `layout.ts`: pure board-fit geometry and the browser viewport/rotation adapter.
- `rewards.ts`: randomized gem placement, collection state and unique explorer unlocks.
- `hints.ts`: limited route hints and local, attempt-based suggestion logic.
- `explorer.ts`, `sounds.ts`: short explorer poses and local sound effects.
- `celebration.ts`: frame-synchronized confetti with a bounded canvas buffer.
- `index.html`, `styles.css`: responsive UI.
- `sw.ts`, `manifest.webmanifest`, `assets/`: install and offline functionality.
- `tests/`: automated domain, session, input/UI integration, persistence and offline tests.

The dependency direction is from the composition root to focused adapters, and from those adapters toward the game session and pure domain modules. The session does not import browser code or access DOM/storage globals. The UI receives read-only game/collection views and requests explicit state changes. For example, input calls `session.moveToward(point)`; maze logic owns collision checks, the session owns gem/score accounting, and the app consumes `session.takeMoveOutcome()` to coordinate visual and sound feedback. Avoid duplicating game rules in UI code. Existing persisted mazes and collection data keep their v1 storage schemas. Starting with v0.20, an additive `_score` field in the progress record makes score and completed maze persistence atomic; older saves without this field fall back to the legacy preference score.

No analytics, accounts, ads, personal information, or external runtime assets.

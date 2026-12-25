# Little Mazes

A small, original maze game for kids that runs in a browser or as an installed iPad web app.

## Play

Drag the green explorer through the maze to the gold star. Walls block movement, and the trail disappears when you backtrack. Generate a new maze whenever you like, or restart the same maze. In Settings, choose a maze size (5×5 to 15×15) and difficulty (Easy, Medium, Hard). On a computer, focus the maze and use the arrow keys.

Difficulty changes the maze generation style and exit placement; it is a heuristic rather than a precisely calibrated rating. Mazes are generated entirely on the device. Preferences and completed-maze count stay in local browser storage.

## Development

There are no third-party dependencies. Use Node.js 20+ and Python 3.

```sh
npm test
npm start
```

Open http://localhost:8000. The service worker runs on localhost or HTTPS. For changes to cached assets, increment the cache version inside `sw.js`; close and reopen all app tabs to allow the new worker to activate.

## Deploy to GitHub Pages

In the repository's **Settings → Pages**, choose **Deploy from a branch**, select **main** and **/ (root)**, and save. The static app needs no build step. Future changes to the publishing branch trigger new deployments. All app URLs are relative, so the app works when hosted under a repository subpath.

## Install and verify offline on iPad

1. Open the published HTTPS page in Safari while online.
2. Use Share → Add to Home Screen to install it.
3. Launch the app from its new icon while connected, and wait for “Ready for offline play”.
4. Enable Airplane Mode, turn Wi-Fi off, quit and relaunch the app, and generate a few mazes.

A first online launch is required. If iPadOS clears website data (such as due to storage pressure), open the app online again to restore the cache.

## Project layout

- `maze.js`: generation, solvability helpers, movement and pointer collision logic.
- `app.js`: rendering, player input, settings and local state.
- `index.html`, `styles.css`: responsive UI.
- `sw.js`, `manifest.webmanifest`, `assets/`: install and offline functionality.
- `tests/`: automated game logic tests.

No analytics, accounts, ads, personal information, or external runtime assets.

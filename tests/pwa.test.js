import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access, readdir } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const root = new URL('../dist/', import.meta.url);
const scope = 'https://example.test/little-mazes/';

test('manifest paths and service worker cache support repository subpaths and offline navigation', async () => {
  const manifest = JSON.parse(await readFile(new URL('manifest.webmanifest', root), 'utf8'));
  assert.equal(new URL(manifest.start_url, scope).href, scope);
  assert.equal(manifest.display, 'standalone');
  for (const icon of manifest.icons) await access(new URL(icon.src, root));
  const handlers = {}, entries = new Map(), removed = [];
  let claimed = false, tookOver = false, networkCalls = 0;
  const keyFor = request => new URL(typeof request === 'string' ? request : request.url, scope).href;
  const cache = {
    async addAll(requests) {
      for (const request of requests) {
        assert.equal(request.cache, 'reload');
        const url = new URL(request.url);
        const path = url.href.slice(scope.length) || 'index.html';
        const content = await readFile(new URL(path, root));
        entries.set(url.href, content);
      }
    },
    async match(request) { return entries.get(keyFor(request)); }
  };
  const source = await readFile(new URL('sw.js', root), 'utf8');
  runInNewContext(source, {
    URL,
    Request: class { constructor(path, options) { this.url = new URL(path, scope).href; this.cache = options.cache; } },
    self: { registration: { scope }, addEventListener: (name, fn) => handlers[name] = fn, clients: { claim: () => { claimed = true; } }, skipWaiting: () => { tookOver = true; } },
    caches: { open: async () => cache, keys: async () => ['unrelated', 'little-mazes-' + scope + '-v0'], delete: async key => { removed.push(key); } },
    fetch: async () => { networkCalls++; throw new Error('offline'); },
  });
  const wait = async name => { let promise; handlers[name]({ waitUntil: p => promise = p }); await promise; };
  await wait('install');
  assert.equal(tookOver, true);
  await wait('activate');
  assert.equal(claimed, true);
  assert.deepEqual(removed, ['little-mazes-' + scope + '-v0']);
  const offlineFetch = async (path, mode) => {
    let response;
    handlers.fetch({ request: { url: new URL(path, scope).href, method: 'GET', mode }, respondWith(p) { response = p; } });
    return response;
  };
  const html = String(await offlineFetch('./', 'navigate'));
  assert.match(html, /Little Mazes/);
  assert.match(html, /id="confetti"[^>]*aria-hidden="true"/);
  assert.match(html, /id="hint-button"[^>]*aria-label="Show a hint"/);
  // The hint is its own toolbar child, not nestled among destructive actions.
  assert.match(html, /<\/div>\s*<button[^>]*id="hint-button"[^>]*>[\s\S]*?<\/button>\s*<div class="actions"/);
  assert.match(String(await offlineFetch('./maze.js', 'cors')), /generateMaze/);
  const app = String(await offlineFetch('./app.js', 'cors'));
  assert.match(app, /createGameSession/);
  assert.match(app, /bindInput/);
  assert.match(String(await offlineFetch('./game-session.js', 'cors')), /createGameSession/);
  assert.match(String(await offlineFetch('./input.js', 'cors')), /bindInput/);
  assert.match(String(await offlineFetch('./board-view.js', 'cors')), /createBoardView/);
  assert.match(String(await offlineFetch('./hint-ui.js', 'cors')), /createHintUI/);
  assert.match(String(await offlineFetch('./collection-ui.js', 'cors')), /bindCollectionUI/);
  assert.match(String(await offlineFetch('./settings.js', 'cors')), /bindSettings/);
  assert.match(String(await offlineFetch('./storage.js', 'cors')), /loadProgress/);
  assert.match(String(await offlineFetch('./dom.js', 'cors')), /requiredElement/);
  assert.match(String(await offlineFetch('./renderer.js', 'cors')), /renderBoard/);
  assert.match(app, /celebrateWin/);
  assert.match(String(await offlineFetch('./celebration.js', 'cors')), /playConfetti/);
  assert.match(String(await offlineFetch('./hints.js', 'cors')), /HintCoach/);
  assert.match(html, /id="settings-dialog"/);
  const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const release = 'v' + version.split('.').slice(0,2).join('.');
  assert.ok(html.includes('<span class="version-label" aria-hidden="true">'+ release +'</span>'));
  assert.ok(html.includes('Preparing offline play… · '+release));
  assert.ok(app.includes('Ready for offline play · '+release));
  assert.match(String(await offlineFetch('./explorer.js', 'cors')), /ExplorerMotion/);
  assert.match(String(await offlineFetch('./sounds.js', 'cors')), /SoundEffects/);
  assert.match(String(await offlineFetch('./rewards.js', 'cors')), /placeGems/);
  assert.match(String(await offlineFetch('./layout.js', 'cors')), /fitBoardWidth/);
  assert.match(html, /id="reset-collection"/);
  assert.match(html, /id="reset-progress"/);
  assert.match(html, /id="reset-confirmation"[^>]*hidden/);
  assert.match(html, /id="gem-progress"/);
  assert.match(html, /id="characters-dialog"/);
  const styles = String(await offlineFetch('./styles.css', 'cors'));
  assert.match(styles, /\.confetti\s*\{[^}]*pointer-events:\s*none/);
  assert.match(styles, /\.toolbar > \.hint-button\s*\{[^}]*grid-column: 2[^}]*width: 100%/);
  assert.match(styles, /\.toolbar > \.hint-button\s*\{[^}]*grid-column: 1;[^}]*grid-row: 3;[^}]*width: min\(82%, 320px\)/);
  assert.match(styles, /\.app\.is-dragging \.toolbar > \.hint-button\s*\{\s*pointer-events: auto/);
  for (const path of ['./styles.css', './manifest.webmanifest', './assets/icon-192.png', './assets/icon-512.png', './assets/victory.mp3']) {
    assert.ok((await offlineFetch(path, 'cors')).length > 0);
  }
  // Every emitted app module must be available from the offline app shell.
  const modules = (await readdir(root)).filter(name => name.endsWith('.js') && name !== 'sw.js');
  for (const name of modules) assert.ok((await offlineFetch('./' + name, 'cors')).length > 0, name);
  assert.equal(networkCalls, 0);
});

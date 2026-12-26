import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, generateMaze, moveTo, neighbors, snapshotGame } from '../dist/maze.js';
import { restoreCollection, awardGem, placeGems } from '../dist/rewards.js';
import { gamesKey, preferencesKey, parsePreferences, loadPreferences, savePreferences, restoreProgress, loadProgress, saveProgress } from '../dist/storage.js';

function memoryStorage(initial = []) {
  const entries = new Map(initial);
  return {
    entries,
    provider: () => ({
      getItem: key => entries.get(key) ?? null,
      setItem: (key, value) => entries.set(key, value),
    }),
  };
}

test('preferences validate persisted values, preserve legacy levels, and respect both toggles', () => {
  assert.deepEqual(parsePreferences(null), { level: 1, score: 0, sound: true, animations: true });
  assert.deepEqual(parsePreferences({ difficulty: 'hard', score: 9, sound: false, animations: false }),
    { level: 5, score: 9, sound: false, animations: false });
  assert.equal(parsePreferences({ difficulty: 'medium' }).level, 3);
  assert.equal(parsePreferences({ size: 7 }).level, 2);
  assert.equal(parsePreferences({ level: 3, difficulty: 'hard' }).level, 3);
  assert.deepEqual(parsePreferences({ level: '4', score: Infinity }), parsePreferences(null));
});

test('storage failures and malformed JSON safely fall back without blocking play', () => {
  const invalid = memoryStorage([[preferencesKey, '{invalid'], [gamesKey, 'not JSON']]);
  const throwing = () => { throw new Error('storage disabled'); };
  for (const provider of [invalid.provider, throwing]) {
    assert.deepEqual(loadPreferences(provider), parsePreferences(null));
    assert.equal(loadProgress(provider).games.size, 0);
    assert.deepEqual(loadProgress(provider).collection, restoreCollection());
  }
  assert.equal(savePreferences(parsePreferences(null), throwing), false);
  assert.equal(saveProgress(new Map(), restoreCollection(), throwing), false);
});

test('saved progress round-trips exact layout, trail, gems and collection for both orientations', () => {
  const { provider, entries } = memoryStorage([['unrelated', 'keep']]);
  const prefs = { level: 1, score: 17, sound: false, animations: true };
  const collection = restoreCollection();
  awardGem(collection, 'pink'); awardGem(collection, 'ruby'); awardGem(collection, 'gold', () => 0);
  const makeGame = (cols, rows) => {
    const maze = generateMaze(cols, rows);
    const game = createGame(maze);
    moveTo(game, neighbors(maze, maze.start)[0]);
    return { ...game, gems: placeGems(maze) };
  };
  const games = new Map([['portrait:1', makeGame(5, 5)], ['landscape:1', makeGame(8, 5)]]);
  assert.equal(savePreferences(prefs, provider), true);
  assert.equal(saveProgress(games, collection, provider), true);
  assert.deepEqual(loadPreferences(provider), prefs);
  assert.deepEqual(loadProgress(provider), { games, collection });
  assert.equal(entries.get('unrelated'), 'keep');
});

test('a damaged snapshot is ignored without erasing another valid maze or collection', () => {
  const game = createGame(generateMaze(5, 5));
  const snapshot = snapshotGame(game);
  const collection = restoreCollection({ total: 4, progress: ['pink'] });
  const restored = restoreProgress({
    'portrait:1': snapshot, // Legacy version did not store gems.
    'landscape:1': { ...snapshot, won: 'invalid' },
    'portrait:2': snapshot, // Valid geometry but incorrect difficulty.
    'portrait:50': snapshot,
    unrelated: true, _collection: collection,
  });
  assert.deepEqual([...restored.games.keys()], ['portrait:1']);
  assert.deepEqual(snapshotGame(restored.games.get('portrait:1')), snapshot);
  assert.ok(restored.games.get('portrait:1').gems.length);
  assert.deepEqual(restored.collection, collection);
});

test('atomic progress score takes precedence over legacy preferences, but invalid metadata does not',()=>{
  const {provider}=memoryStorage([[preferencesKey,JSON.stringify({level:3,score:17,sound:false,animations:true})]]);
  assert.equal(loadPreferences(provider).score,17,'legacy fallback');
  for(const invalid of [-1,1.5,'18',null,Number.MAX_SAFE_INTEGER+1]){
    const {provider:invalidProvider}=memoryStorage([[preferencesKey,JSON.stringify({score:17})],[gamesKey,JSON.stringify({_score:invalid})]]);
    assert.equal(loadPreferences(invalidProvider).score,17);
  }
  assert.ok(saveProgress(new Map(),restoreCollection(),provider,18));
  assert.deepEqual(loadPreferences(provider),{level:3,score:18,sound:false,animations:true});
  assert.ok(saveProgress(new Map(),restoreCollection(),provider,0));
  assert.equal(loadPreferences(provider).score,0,'reset zero cannot be replaced by old score');
});

test('legacy JavaScript v0.16 saved state restores exact geometry, position, gems and collection', async()=>{
  const {readFile}=await import('node:fs/promises');
  const old=JSON.parse(await readFile(new URL('fixtures/saves/v0.16.json',import.meta.url),'utf8'));
  const {provider}=memoryStorage([[preferencesKey,JSON.stringify(old.preferences)],[gamesKey,JSON.stringify(old.progress)]]);
  const restored=loadProgress(provider);
  const snap=old.progress['landscape:5'];
  assert.deepEqual({...snapshotGame(restored.games.get('landscape:5')),gems:restored.games.get('landscape:5').gems},snap);
  assert.equal(restored.collection.selected,old.progress._collection.selected);
  assert.deepEqual(restored.collection.progress,old.progress._collection.progress);
  assert.deepEqual(loadPreferences(provider),old.preferences);
});

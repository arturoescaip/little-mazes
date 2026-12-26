import { isRecord, LEVELS, restoreGame, snapshotGame } from './maze.js';
import { restoreCollection, restoreGems } from './rewards.js';
import type { Collection, MazeGame } from './rewards.js';

// Persist only the data the game needs. The storage provider is injectable
// for tests and is evaluated inside try/catch: browser storage can throw.
type StoragePort = Pick<Storage, 'getItem' | 'setItem'>;
type StorageProvider = () => StoragePort;
const browserStorage: StorageProvider = () => localStorage;

export const preferencesKey = 'little-mazes.preferences.v1';
export const gamesKey = 'little-mazes.games.v1';

export interface Preferences {
  level: number;
  score: number;
  sound: boolean;
  animations: boolean;
}

export type MazeKey = `${'portrait' | 'landscape'}:${number}`;
export type SavedGames = Map<MazeKey, MazeGame>;

export function parsePreferences(value: unknown): Preferences {
  const p = isRecord(value) ? value : {};
  // Preserve the previous score and migrate the old difficulty menu.
  const legacyLevel = p.difficulty === 'hard' ? 5 : p.difficulty === 'medium' ? 3
    : typeof p.size === 'number' && p.size > 5 ? 2 : 1;
  return {
    level: typeof p.level === 'number' && Number.isInteger(p.level) && p.level >= 1 && p.level <= LEVELS.length
      ? p.level : legacyLevel,
    score: typeof p.score === 'number' && Number.isSafeInteger(p.score) && p.score >= 0 ? p.score : 0,
    sound: p.sound !== false,
    animations: p.animations !== false,
  };
}

export function loadPreferences(storage: StorageProvider = browserStorage): Preferences {
  let preferences = parsePreferences(undefined);
  try {
    preferences = parsePreferences(JSON.parse(storage().getItem(preferencesKey) || '{}'));
  } catch { /* Preferences may be absent or damaged independently of progress. */ }
  // The score is authoritative alongside the completed maze, not in a
  // second write that can fail independently. Older saves have no _score.
  try {
    const saved: unknown = JSON.parse(storage().getItem(gamesKey) || '{}');
    if (isRecord(saved) && typeof saved._score === 'number' &&
        Number.isSafeInteger(saved._score) && saved._score >= 0) {
      preferences.score = saved._score;
    }
  } catch { /* Retain the legacy preference score when progress is unavailable. */ }
  return preferences;
}

export function savePreferences(prefs: Preferences, storage: StorageProvider = browserStorage): boolean {
  try {
    storage().setItem(preferencesKey, JSON.stringify(prefs));
    return true;
  } catch { return false; }
}

function isMazeKey(key: string): key is MazeKey {
  return /^(portrait|landscape):([1-5])$/.test(key);
}

export function restoreProgress(value: unknown): { games: SavedGames; collection: Collection } {
  const saved = isRecord(value) ? value : {};
  const games: SavedGames = new Map();
  const collection = restoreCollection(saved._collection);
  for (const [key, snapshot] of Object.entries(saved)) {
    if (!isMazeKey(key) || !isRecord(snapshot)) continue;
    const [orientation, level] = key.split(':');
    const game = restoreGame(snapshot);
    const size = LEVELS[Number(level) - 1].size;
    if (!game || game.maze.rows !== size) continue;
    if (orientation === 'portrait' ? game.maze.cols !== size : game.maze.cols <= size) continue;
    games.set(key, { ...game, gems: restoreGems(game, snapshot.gems) });
  }
  return { games, collection };
}

export function loadProgress(storage: StorageProvider = browserStorage): ReturnType<typeof restoreProgress> {
  try {
    const saved: unknown = JSON.parse(storage().getItem(gamesKey) || '{}');
    return restoreProgress(saved);
  } catch {
    return restoreProgress(undefined);
  }
}

export function saveProgress(games: SavedGames, collection: Collection, storage: StorageProvider = browserStorage, score?: number): boolean {
  try {
    storage().setItem(gamesKey, JSON.stringify({
      ...Object.fromEntries([...games].map(([key, game]) => [key, { ...snapshotGame(game), gems: game.gems }])),
      _collection: collection,
      ...(score === undefined ? {} : { _score: score }),
    }));
    return true;
  } catch { return false; }
}

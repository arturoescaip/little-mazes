import { createGame, dimensionsForLevel, generateMaze, LEVELS, moveBy, moveToward } from './maze.js';
import { awardGem, collectGem, placeGems, restoreCollection } from './rewards.js';
import type { Point, RandomSource } from './maze.js';
import type { CharacterId, Collection, Gem, GemColor, MazeGame } from './rewards.js';
import type { MazeKey, Preferences, SavedGames } from './storage.js';

export type MazeMode = 'resume' | 'restart' | 'new';
export type ResetIntent = 'collection' | 'all';
export type GameView = Readonly<Pick<MazeGame, 'maze' | 'player' | 'position' | 'won'>> & {
  readonly trail: readonly number[];
  readonly gems: readonly Gem[];
};
export type CollectionView = Readonly<Pick<Collection, 'selected' | 'total'>> & {
  readonly unlocked: readonly CharacterId[];
  readonly pending: readonly CharacterId[];
  readonly progress: readonly GemColor[];
  readonly pendingGems: Readonly<Partial<Record<CharacterId, readonly GemColor[]>>>;
};
export interface BoardShape {
  readonly horizontal: boolean;
  readonly aspect: number;
}
interface SessionOptions {
  readonly preferences: Preferences;
  readonly progress: { games: SavedGames; collection: Collection };
  readonly board: BoardShape;
  readonly persistPreferences: (preferences: Preferences) => boolean;
  readonly persistProgress: (games: SavedGames, collection: Collection, score: number) => boolean;
  readonly random?: RandomSource;
}
export type MoveOutcome =
  | { readonly kind: 'idle' }
  | { readonly kind: 'moved'; readonly gems: readonly GemColor[] }
  | { readonly kind: 'won'; readonly gems: readonly GemColor[] };

// One session owns mutable game and collection state. Its consumers receive
// read-only views and invoke operations rather than writing that state.
// No browser, input events, rendering, sound, timers or storage globals.
export function createGameSession({ preferences, progress, board, persistPreferences, persistProgress, random = Math.random }: SessionOptions) {
  const prefs = preferences;
  const games = progress.games;
  let collection = progress.collection;
  let pickedGems: GemColor[] = [];
  let completionRecorded = false;
  let pendingOutcome: MoveOutcome['kind'] = 'idle';

  function selectMaze(mode: MazeMode, { horizontal, aspect }: BoardShape): MazeGame {
    const key: MazeKey = `${horizontal ? 'landscape' : 'portrait'}:${prefs.level}`;
    const saved = games.get(key);
    let active: MazeGame;
    if (mode === 'restart' && saved) {
      active = { ...createGame(saved.maze), gems: saved.gems };
    } else if (mode === 'new' || !saved) {
      const { cols, rows, difficulty } = dimensionsForLevel(prefs.level, horizontal, aspect);
      const maze = generateMaze(cols, rows, difficulty, random);
      active = { ...createGame(maze), gems: placeGems(maze, random) };
    } else active = saved;
    pickedGems = [];
    completionRecorded = active.won;
    pendingOutcome = 'idle';
    active.onEnterCell = cell => {
      const color = collectGem(active, cell);
      if (color) { awardGem(collection, color, random); pickedGems.push(color); }
    };
    games.set(key, active);
    return active;
  }

  let game = selectMaze('resume', board);
  const savePreferences = () => persistPreferences(prefs);
  const save = () => persistProgress(games, collection, prefs.score);

  function changeLevel(delta: number, shape: BoardShape): boolean {
    const next = prefs.level + delta;
    if (!Number.isInteger(next) || next < 1 || next > LEVELS.length) return false;
    prefs.level = next;
    savePreferences();
    game = selectMaze('resume', shape);
    return true;
  }

  // Award completion at the domain transition, even when a consumer has
  // not yet processed its presentation feedback. Coalesced pointer samples
  // may produce several moves, but one completed maze produces one win.
  function recordMove(moved: boolean): boolean {
    if (!moved) return false;
    if (game.won && !completionRecorded) {
      completionRecorded = true;
      prefs.score++;
      pendingOutcome = 'won';
    } else if (pendingOutcome !== 'won') pendingOutcome = 'moved';
    return true;
  }

  function takeMoveOutcome(): MoveOutcome {
    const kind = pendingOutcome;
    const gems = pickedGems;
    pickedGems = [];
    pendingOutcome = 'idle';
    return kind === 'idle' ? { kind } : { kind, gems };
  }

  function selectCharacter(id: CharacterId): boolean {
    if (!collection.unlocked.includes(id) || collection.pending.includes(id)) return false;
    collection.selected = id;
    save();
    return true;
  }

  function nextMaze(useNewCharacter: boolean, shape: BoardShape): boolean {
    if (!game.won) return false;
    const id = collection.pending.shift();
    if (id) {
      delete collection.pendingGems[id];
      if (useNewCharacter) collection.selected = id;
    }
    game = selectMaze('new', shape);
    return true;
  }

  function resetProgress(kind: ResetIntent, shape: BoardShape): boolean {
    collection = restoreCollection();
    if (kind === 'all') {
      prefs.score = 0;
      prefs.level = 1;
      games.clear();
      const preferencesSaved = savePreferences();
      game = selectMaze('new', shape);
      return preferencesSaved;
    }
    // The collection can be cleared independently of any maze's geometry,
    // movement or score; offer new gems only in unvisited cells.
    for (const saved of games.values()) {
      saved.gems = saved.won ? [] : placeGems(saved.maze, random, saved.trail);
    }
    game = selectMaze('resume', shape);
    return true;
  }

  function togglePreference(key: 'sound' | 'animations') {
    prefs[key] = !prefs[key];
    savePreferences();
  }

  return {
    get game(): GameView { return game; },
    get preferences(): Readonly<Preferences> { return prefs; },
    get collection(): CollectionView { return collection; },
    hasSavedLandscape: () => games.has(`landscape:${prefs.level}`),
    openMaze(mode: MazeMode, shape: BoardShape) { game = selectMaze(mode, shape); },
    moveToward: (target: Point) => recordMove(moveToward(game, target)),
    moveBy: (dx: number, dy: number) => recordMove(moveBy(game, dx, dy)),
    changeLevel, takeMoveOutcome, selectCharacter, nextMaze, resetProgress,
    togglePreference, savePreferences, save,
  };
}

export type GameSession = ReturnType<typeof createGameSession>;

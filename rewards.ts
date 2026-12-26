import { distances, neighbors, isRecord } from './maze.js';

import type { Maze, Game, RandomSource } from './maze.js';

// Equal value for every color; pink is a little more common.
export const GEM_COLORS = {
  pink: '#ef65ae', ruby: '#e44359', sapphire: '#3585eb',
  emerald: '#28ae73', amethyst: '#995ae0', gold: '#e5ab19', orange: '#ee8434',
} as const;
export type GemColor = keyof typeof GEM_COLORS;
export interface Gem { readonly cell: number; readonly color: GemColor }
export type MazeGame = Game & { gems: Gem[] };
const gemPalette: readonly GemColor[] = ['pink', 'pink', 'ruby', 'sapphire', 'emerald', 'amethyst', 'gold', 'orange'];
export const CHARACTERS = [
  { id: 'explorer', name: 'Green explorer', icon: '●' },
  { id: 'fox', name: 'Fox', icon: '🦊' },
  { id: 'dog', name: 'Dog', icon: '🐶' },
  { id: 'cat', name: 'Cat', icon: '🐱' },
  { id: 'dinosaur', name: 'Dinosaur', icon: '🦖' },
  { id: 'robot', name: 'Robot', icon: '🤖' },
  { id: 'panda', name: 'Panda', icon: '🐼' },
  { id: 'lion', name: 'Lion', icon: '🦁' },
  { id: 'penguin', name: 'Penguin', icon: '🐧' },
  { id: 'frog', name: 'Frog', icon: '🐸' },
  { id: 'dragon', name: 'Dragon', icon: '🐲' },
  { id: 'astronaut', name: 'Astronaut', icon: '🧑‍🚀' },
] as const;
export type CharacterId = typeof CHARACTERS[number]['id'];
export interface Collection {
  unlocked: CharacterId[];
  pending: CharacterId[];
  selected: CharacterId;
  pendingGems: Partial<Record<CharacterId, GemColor[]>>;
  total: number;
  progress: GemColor[];
}
const starters = CHARACTERS.slice(0, 3).map(c => c.id);
const knownColor = (color: unknown): color is GemColor => typeof color === 'string' && Object.hasOwn(GEM_COLORS, color);
const knownCharacter = (id: unknown): id is CharacterId => CHARACTERS.some(c => c.id === id);
const pick = <T>(array: readonly T[], random: RandomSource): T => array[Math.floor(random() * array.length)];
export const characterFor = (id: unknown) => CHARACTERS.find(c => c.id === id) || CHARACTERS[0];

export function placeGems(maze: Maze, random: RandomSource = Math.random, excluded: readonly number[] = []): Gem[] {
  const blocked = new Set([maze.start, maze.goal, ...excluded]);
  const goals = distances(maze, maze.goal);
  const route = new Set();
  let cell = maze.start;
  while (cell !== maze.goal && goals[cell] > 0) {
    const next = neighbors(maze, cell).find(n => goals[n] === goals[cell] - 1);
    if (next === undefined) break;
    cell = next;
    route.add(cell);
  }
  const available = goals.flatMap((d, n) => d >= 0 && !blocked.has(n) ? [n] : []);
  const [min, max] = maze.rows <= 5 ? [1, 2] : maze.rows <= 9 ? [2, 3] : [3, 5];
  const count = Math.min(available.length, min + Math.floor(random() * (max - min + 1)));
  const gems: Gem[] = [];
  const add = (candidates: number[]) => {
    if (!candidates.length || gems.length >= count) return;
    const cell = pick(candidates, random);
    gems.push({ cell, color: pick(gemPalette, random) });
    available.splice(available.indexOf(cell), 1);
  };
  // Guarantee a reward on the solution when possible, plus an optional
  // detour to a dead end when there is room for a second gem.
  add(available.filter(n => route.has(n)));
  const branches = available.filter(n => !route.has(n));
  const deadEnds = branches.filter(n => neighbors(maze, n).length === 1);
  add(deadEnds.length ? deadEnds : branches);
  while (gems.length < count) add(available);
  return gems;
}

export function restoreGems(game: Game, stored: unknown, random: RandomSource = Math.random): Gem[] {
  // Upgrade an old maze in place, never regenerating its layout or trail.
  if (!Array.isArray(stored)) return game.won ? [] : placeGems(game.maze, random, game.trail);
  const cells = new Set([game.maze.start, game.maze.goal]);
  const count = game.maze.cols * game.maze.rows;
  const gems: Gem[] = [];
  for (const g of stored as unknown[]) {
    if (!isRecord(g) || typeof g.cell !== 'number' || !Number.isInteger(g.cell) ||
        g.cell < 0 || g.cell >= count || cells.has(g.cell) || !knownColor(g.color)) continue;
    cells.add(g.cell);
    gems.push({ cell: g.cell, color: g.color });
    if (gems.length === 5) break;
  }
  return gems;
}

export function collectGem(game: { gems: Gem[] }, cell: number) {
  const index = game.gems.findIndex(g => g.cell === cell);
  if (index === -1) return null;
  return game.gems.splice(index, 1)[0].color;
}

export const nextGoal = (state: { readonly unlocked: readonly CharacterId[] }) => state.unlocked.length === CHARACTERS.length ? 0
  : state.unlocked.length === starters.length ? 3 : 5;

export function restoreCollection(value: unknown = {}): Collection {
  const saved = isRecord(value) ? value : {};
  const ids = (value: unknown): CharacterId[] =>
    Array.isArray(value) ? value.filter(knownCharacter) : [];
  const colors = (value: unknown): GemColor[] =>
    Array.isArray(value) ? value.filter(knownColor) : [];
  const unlocked = [...new Set([...starters, ...ids(saved.unlocked)])];
  const pending = [...new Set(ids(saved.pending).filter(id => unlocked.includes(id) && !starters.includes(id)))];
  const selected = knownCharacter(saved.selected) && unlocked.includes(saved.selected) ? saved.selected : starters[0];
  const pendingGems: Collection['pendingGems'] = {};
  const storedGems = isRecord(saved.pendingGems) ? saved.pendingGems : {};
  for (const id of pending) pendingGems[id] = colors(storedGems[id]).slice(0, 5);
  const state: Collection = {
    unlocked, pending, selected, pendingGems,
    total: typeof saved.total === 'number' && Number.isSafeInteger(saved.total) && saved.total >= 0 ? saved.total : 0,
    progress: [],
  };
  state.progress = colors(saved.progress).slice(0, Math.max(0, nextGoal(state) - 1));
  return state;
}

export function awardGem(state: Collection, color: GemColor, random: RandomSource = Math.random): CharacterId | null {
  if (!knownColor(color)) return null;
  state.total++;
  const goal = nextGoal(state);
  if (!goal) return null;
  state.progress.push(color);
  if (state.progress.length < goal) return null;
  const remaining = CHARACTERS.filter(c => !state.unlocked.includes(c.id));
  const id = pick(remaining, random).id;
  state.unlocked.push(id);
  state.pending.push(id);
  state.pendingGems[id] = [...state.progress];
  state.progress = [];
  return id;
}

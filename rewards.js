import { distances, neighbors } from './maze.js';

// Equal value for every color; pink is a little more common.
export const GEM_COLORS = {
  pink: '#ef65ae', ruby: '#e44359', sapphire: '#3585eb',
  emerald: '#28ae73', amethyst: '#995ae0', gold: '#e5ab19', orange: '#ee8434',
};
const gemPalette = ['pink', 'pink', 'ruby', 'sapphire', 'emerald', 'amethyst', 'gold', 'orange'];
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
];
const starters = CHARACTERS.slice(0, 3).map(c => c.id);
const knownColor = color => Object.hasOwn(GEM_COLORS, color);
const knownCharacter = id => CHARACTERS.some(c => c.id === id);
const pick = (array, random) => array[Math.floor(random() * array.length)];
export const characterFor = id => CHARACTERS.find(c => c.id === id) || CHARACTERS[0];

export function placeGems(maze, random = Math.random, excluded = []) {
  const blocked = new Set([maze.start, maze.goal, ...excluded]);
  const goals = distances(maze, maze.goal);
  const route = new Set();
  let cell = maze.start;
  while (cell !== maze.goal && goals[cell] > 0) {
    cell = neighbors(maze, cell).find(n => goals[n] === goals[cell] - 1);
    route.add(cell);
  }
  const available = goals.flatMap((d, n) => d >= 0 && !blocked.has(n) ? [n] : []);
  const [min, max] = maze.rows <= 5 ? [1, 2] : maze.rows <= 9 ? [2, 3] : [3, 5];
  const count = Math.min(available.length, min + Math.floor(random() * (max - min + 1)));
  const gems = [];
  const add = candidates => {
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

export function restoreGems(game, stored, random = Math.random) {
  // Upgrade an old maze in place, never regenerating its layout or trail.
  if (!Array.isArray(stored)) return game.won ? [] : placeGems(game.maze, random, game.trail);
  const cells = new Set([game.maze.start, game.maze.goal]);
  const count = game.maze.cols * game.maze.rows;
  return stored.filter(g => {
    if (!g || !Number.isInteger(g.cell) || g.cell < 0 || g.cell >= count ||
        cells.has(g.cell) || !knownColor(g.color)) return false;
    cells.add(g.cell);
    return true;
  }).slice(0, 5).map(g => ({ cell: g.cell, color: g.color }));
}

export function collectGem(game, cell) {
  const index = game.gems.findIndex(g => g.cell === cell);
  if (index === -1) return null;
  return game.gems.splice(index, 1)[0].color;
}

export const nextGoal = state => state.unlocked.length === CHARACTERS.length ? 0
  : state.unlocked.length === starters.length ? 3 : 5;

export function restoreCollection(saved = {}) {
  saved ||= {};
  const unlocked = [...new Set([...starters, ...(Array.isArray(saved.unlocked) ? saved.unlocked.filter(knownCharacter) : [])])];
  const pending = Array.isArray(saved.pending) ? [...new Set(saved.pending.filter(id => unlocked.includes(id) && !starters.includes(id)))] : [];
  const selected = unlocked.includes(saved.selected) ? saved.selected : starters[0];
  const state = {
    unlocked, pending, selected,
    pendingGems: Object.fromEntries(pending.map(id => [id,
      (Array.isArray(saved.pendingGems?.[id]) ? saved.pendingGems[id].filter(knownColor) : []).slice(0, 5)])),
    total: Number.isSafeInteger(saved.total) && saved.total >= 0 ? saved.total : 0,
    progress: [],
  };
  if (Array.isArray(saved.progress)) state.progress = saved.progress.filter(knownColor).slice(0, Math.max(0, nextGoal(state) - 1));
  return state;
}

export function awardGem(state, color, random = Math.random) {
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

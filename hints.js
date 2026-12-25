import { distances, neighbors } from './maze.js';

export const HINT_STEPS = 4;

// The maze is a tree, so decreasing distance to the goal always identifies
// the unique correct next passage, including when backing out of a dead end.
export function hintRoute(maze, player, steps = HINT_STEPS, goalDistances = distances(maze, maze.goal)) {
  if (!Number.isInteger(player) || player < 0 || player >= goalDistances.length ||
      player === maze.goal || goalDistances[player] < 0) return [];
  const path = [player];
  for (let i = 0; i < steps && player !== maze.goal; i++) {
    const next = neighbors(maze, player).find(cell => goalDistances[cell] === goalDistances[player] - 1);
    if (next === undefined) break;
    path.push(next);
    player = next;
  }
  return path.length > 1 ? path : [];
}

// A suggestion is an invitation, never an automatic solution or penalty.
// Track only this attempt, locally in memory; a newly opened maze is quiet
// until the player actually tries to move.
export class HintCoach {
  constructor(maze, player) {
    this.maze = maze;
    this.goalDistances = distances(maze, maze.goal);
    this.reset(player);
  }

  reset(player) {
    this.player = player;
    this.best = this.goalDistances[player];
    this.started = false;
    this.suggested = false;
    this.stepsWithoutBest = 0;
    this.attemptsInCell = 0;
    this.lastBestAt = this.lastCloserAt = this.lastCellAt = this.lastAttemptAt = 0;
  }

  noteAttempt(player, now) {
    const distance = this.goalDistances[player];
    if (!this.started) {
      this.started = true;
      this.lastBestAt = this.lastCloserAt = this.lastCellAt = now;
    }
    if (player !== this.player) {
      if (distance < this.goalDistances[this.player]) this.lastCloserAt = now;
      this.player = player;
      this.lastCellAt = now;
      this.attemptsInCell = 0;
      if (distance < this.best) {
        this.best = distance;
        this.lastBestAt = now;
        this.stepsWithoutBest = 0;
        this.suggested = false;
      } else {
        this.stepsWithoutBest++;
      }
    }
    this.attemptsInCell++;
    this.lastAttemptAt = now;
  }

  shouldSuggest(now) {
    if (!this.started || this.player === this.maze.goal) return false;
    const blocked = this.attemptsInCell >= 3 && now - this.lastCellAt >= 6500 && now - this.lastAttemptAt <= 2000;
    const wandering = this.stepsWithoutBest >= 5 && now - this.lastBestAt >= 12000;
    const paused = now - this.lastCloserAt >= 18000;
    this.suggested ||= blocked || wandering || paused;
    return this.suggested;
  }

  route(player) {
    return hintRoute(this.maze, player, HINT_STEPS, this.goalDistances);
  }
}

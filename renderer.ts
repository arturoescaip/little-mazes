import { PLAYER_RADIUS } from './maze.js';
import type { Maze, Point } from './maze.js';
import { GEM_COLORS, characterFor } from './rewards.js';
import type { MazeGame, Gem, GemColor, CharacterId } from './rewards.js';
import type { ExplorerMotion } from './explorer.js';

// The controller owns state, timing and input. These rendering functions
// paint the supplied state and never change game progress or storage.
export interface BoardLayout {
  readonly width: number;
  readonly height: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly unit: number;
}

function center(maze: Maze, index: number): [number, number] {
  return [index % maze.cols + .5, Math.floor(index / maze.cols) + .5];
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, outer: number, inner: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? inner : outer;
    const px = x + Math.cos(angle) * r, py = y + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawHint(ctx: CanvasRenderingContext2D, maze: Maze, hintPath: readonly number[]) {
  if (hintPath.length < 2) return;
  // Gold dotted breadcrumbs stand out above the mint trail, including
  // when the correct direction is to backtrack. The tip stays in its cell.
  const points = hintPath.map(index => center(maze, index));
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.setLineDash([]);
  ctx.strokeStyle = '#fff2bb';
  ctx.lineWidth = .27;
  ctx.stroke();
  ctx.setLineDash([.08, .19]);
  ctx.strokeStyle = '#bb7813';
  ctx.lineWidth = .15;
  ctx.stroke();
  ctx.setLineDash([]);
  const [x,y] = points[points.length - 1], [prevX,prevY] = points[points.length - 2];
  const dx = x - prevX, dy = y - prevY;
  ctx.beginPath();
  ctx.moveTo(x + dx*.23, y + dy*.23);
  ctx.lineTo(x - dx*.19 - dy*.22, y - dy*.19 + dx*.22);
  ctx.lineTo(x - dx*.19 + dy*.22, y - dy*.19 - dx*.22);
  ctx.closePath();
  ctx.fillStyle = '#bb7813';
  ctx.fill();
  ctx.strokeStyle = '#fff2bb';
  ctx.lineWidth = .035;
  ctx.stroke();
}

function drawGem(ctx: CanvasRenderingContext2D, x: number, y: number, color: GemColor) {
  // Faceted gem silhouette, small enough to leave the walls and hints clear.
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(.014, .014);
  ctx.beginPath();
  ctx.moveTo(-12, -18); ctx.lineTo(12, -18); ctx.lineTo(20, -5);
  ctx.lineTo(0, 23); ctx.lineTo(-20, -5); ctx.closePath();
  ctx.fillStyle = GEM_COLORS[color]; ctx.fill();
  ctx.strokeStyle = '#594b54'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-12, -18); ctx.lineTo(-7, -5); ctx.lineTo(7, -5); ctx.lineTo(12, -18);
  ctx.moveTo(-20, -5); ctx.lineTo(20, -5);
  ctx.moveTo(-7, -5); ctx.lineTo(0, 23); ctx.lineTo(7, -5);
  ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.restore();
}

type BoardState = Readonly<Pick<MazeGame, 'maze' | 'position' | 'won'>> & {
  readonly trail: readonly number[];
  readonly gems: readonly Gem[];
};

export function renderBoard(
  canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D,
  game: BoardState, hintPath: readonly number[], finger: Point | null,
  held: boolean, pixelRatio: number,
): BoardLayout | null {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (width <= 0 || height <= 0) return null;
  const dpr = Math.min(pixelRatio, 3);
  const pixelsWide = Math.round(width * dpr), pixelsHigh = Math.round(height * dpr);
  if (canvas.width !== pixelsWide || canvas.height !== pixelsHigh) {
    canvas.width = pixelsWide; canvas.height = pixelsHigh;
  }
  const { cols, rows, walls, start, goal } = game.maze;
  const wall = Math.max(1.2, Math.min(5.5, width / cols * .085, height / rows * .085));
  const margin = wall * .6;
  const unit = Math.min((width - margin * 2) / cols, (height - margin * 2) / rows);
  const offsetX = (width - unit * cols) / 2, offsetY = (height - unit * rows) / 2;
  const layout = { width, height, offsetX, offsetY, unit };
  ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.translate(offsetX, offsetY);
  ctx.scale(unit, unit);
  ctx.fillStyle = '#fefcf3';
  ctx.fillRect(0, 0, cols, rows);

  // Subtle alternating path cells support spatial orientation.
  ctx.fillStyle = '#f5f4e9';
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) if ((x + y) % 2 === 0) ctx.fillRect(x, y, 1, 1);
  }
  const [sx, sy] = center(game.maze, start);
  ctx.fillStyle = '#dcecdc'; ctx.fillRect(sx - .44, sy - .44, .88, .88);
  const [gx, gy] = center(game.maze, goal);
  ctx.fillStyle = '#fff1bc'; ctx.fillRect(gx - .46, gy - .46, .92, .92);

  // Trail disappears as the explorer backtracks.
  if (game.trail.length > 1 || Math.hypot(game.position.x - sx, game.position.y - sy) > .01) {
    ctx.beginPath();
    for (let i = 0; i < game.trail.length; i++) {
      const [x, y] = center(game.maze, game.trail[i]);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.lineTo(game.position.x, game.position.y);
    ctx.strokeStyle = held ? '#69bc91' : '#aad8bc'; ctx.lineWidth = held ? .30 : .24; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
  }

  if (!game.won) drawHint(ctx, game.maze, hintPath);
  if (!game.won) for (const gem of game.gems) drawGem(ctx, ...center(game.maze, gem.cell), gem.color);

  ctx.strokeStyle = '#35594e'; ctx.lineWidth = wall / unit; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i < walls.length; i++) {
    const x = i % cols, y = Math.floor(i / cols), w = walls[i];
    if (w & 1) { ctx.moveTo(x, y); ctx.lineTo(x + 1, y); }
    if (w & 8) { ctx.moveTo(x, y); ctx.lineTo(x, y + 1); }
    if (x === cols - 1 && w & 2) { ctx.moveTo(x + 1, y); ctx.lineTo(x + 1, y + 1); }
    if (y === rows - 1 && w & 4) { ctx.moveTo(x, y + 1); ctx.lineTo(x + 1, y + 1); }
  }
  ctx.stroke();

  if (!game.won) {
    star(ctx, gx, gy + .035, .34, .16); ctx.fillStyle = '#d99b28'; ctx.fill();
    star(ctx, gx, gy, .34, .16); ctx.fillStyle = '#f7c54c'; ctx.fill();
    ctx.strokeStyle = '#c1801e'; ctx.lineWidth = .025; ctx.stroke();
  }

  const { x: px, y: py } = game.position;
  if (held && finger && Math.hypot(finger.x - px, finger.y - py) > .4 &&
      finger.x >= 0 && finger.y >= 0 && finger.x <= cols && finger.y <= rows) {
    ctx.beginPath(); ctx.arc(finger.x, finger.y, .14, 0, Math.PI * 2);
    ctx.strokeStyle = '#d28d2c'; ctx.lineWidth = .045; ctx.stroke();
  }
  return layout;
}

export function renderExplorer(
  canvas: HTMLCanvasElement, explorerLayer: HTMLCanvasElement, ex: CanvasRenderingContext2D,
  layout: BoardLayout, position: Point, held: boolean, pose: ReturnType<ExplorerMotion['pose']>,
  selected: CharacterId, sparkleColor: string, pixelRatio: number,
): void {
  const { x: px, y: py } = position;
  // A small independently positioned canvas keeps blinks and expressions
  // off the large maze canvas, particularly on high-DPI tablets.
  const size = Math.max(1, Math.ceil(layout.unit * 1.45));
  const pixels = Math.max(1, Math.round(size * Math.min(pixelRatio, 2)));
  if (explorerLayer.width !== pixels || explorerLayer.height !== pixels) {
    explorerLayer.width = explorerLayer.height = pixels;
  }
  explorerLayer.style.width = explorerLayer.style.height = size + 'px';
  const left = (canvas.offsetLeft || 0) + layout.offsetX + px * layout.unit - size / 2;
  const top = (canvas.offsetTop || 0) + layout.offsetY + py * layout.unit - size / 2;
  explorerLayer.style.transform = `translate3d(${left}px,${top}px,0)`;
  const scale = pixels / size * layout.unit;
  ex.setTransform(1, 0, 0, 1, 0, 0);
  ex.clearRect(0, 0, pixels, pixels);
  ex.setTransform(scale, 0, 0, scale, pixels / 2 - px * scale, pixels / 2 - py * scale);
  if (held) {
    ex.beginPath(); ex.arc(px, py, .45, 0, Math.PI * 2);
    ex.fillStyle = 'rgba(65, 164, 115, .20)'; ex.fill();
    ex.beginPath(); ex.arc(px, py, .38, 0, Math.PI * 2);
    ex.strokeStyle = '#177351'; ex.lineWidth = .045; ex.stroke();
    ex.beginPath(); ex.arc(px, py, .335, 0, Math.PI * 2);
    ex.strokeStyle = '#fffdf7'; ex.lineWidth = .045; ex.stroke();
  }
  if (pose.sparkle > 0) {
    ex.fillStyle = sparkleColor;
    for (const [dx, dy] of [[-.48,-.36],[.48,-.36],[0,.58]]) {
      const x = px+dx, y = py+dy, r = .025 + .085*pose.sparkle;
      ex.beginPath(); ex.moveTo(x,y-r); ex.lineTo(x+r*.35,y-r*.35); ex.lineTo(x+r,y);
      ex.lineTo(x+r*.35,y+r*.35); ex.lineTo(x,y+r); ex.lineTo(x-r*.35,y+r*.35);
      ex.lineTo(x-r,y); ex.lineTo(x-r*.35,y-r*.35); ex.closePath(); ex.fill();
    }
  }
  const a = scale * pose.sx, b = scale * pose.sy;
  ex.setTransform(a, 0, 0, b, pixels / 2 - px*a, pixels / 2 - py*b);
  if (selected !== 'explorer') {
    const character = characterFor(selected);
    ex.setTransform(pose.sx, 0, 0, pose.sy, pixels / 2, pixels / 2);
    ex.font = `${scale * .66}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    ex.textAlign = 'center'; ex.textBaseline = 'middle';
    ex.fillText(character.icon, 0, scale * .025);
  } else {
    ex.fillStyle = '#23604c'; ex.beginPath(); ex.arc(px, py + .025, PLAYER_RADIUS, 0, Math.PI * 2); ex.fill();
    ex.fillStyle = held ? '#3ab87e' : '#53a779'; ex.beginPath(); ex.arc(px, py, PLAYER_RADIUS, 0, Math.PI * 2); ex.fill();
    ex.strokeStyle = '#23604c'; ex.lineWidth = .025; ex.stroke();
    for (const eye of [-.11, .11]) {
      if (pose.blink) {
        ex.beginPath(); ex.moveTo(px+eye-.05, py-.055); ex.lineTo(px+eye+.05, py-.055);
        ex.strokeStyle = '#203f36'; ex.lineWidth = .027; ex.stroke();
      } else {
        ex.fillStyle = '#f4f8e9'; ex.beginPath(); ex.arc(px+eye, py-.065, .072, 0, Math.PI*2); ex.fill();
        ex.fillStyle = '#203f36'; ex.beginPath(); ex.arc(px+eye+pose.x*.028, py-.065+pose.y*.028, .032, 0, Math.PI*2); ex.fill();
      }
    }
    ex.beginPath(); ex.arc(px, py + .04, .09, .08, Math.PI - .08);
    ex.strokeStyle = '#203f36'; ex.lineWidth = .027; ex.stroke();
  }
}

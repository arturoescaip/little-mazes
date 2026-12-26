// Draw the whole reward on one transparent, low-resolution canvas rather
// than asking the browser to composite dozens of animated DOM elements.
const COLORS = ['#eaa629', '#e86f7b', '#348e75', '#71a8e7', '#9476c7', '#ef9f52'];
const RAIN_COUNT = 56, PARTICLE_COUNT = 84;
const MAX_PIXELS = 800_000;
const DURATION_MS = 3050;
const STAR = Array.from({length:10}, (_, i) => {
  const angle = i * Math.PI / 5 - Math.PI / 2, radius = i % 2 ? .24 : .54;
  return [Math.cos(angle) * radius, Math.sin(angle) * radius];
});

// One capped backing buffer, at most one pixel per CSS pixel. On a Retina
// display this avoids allocating and clearing a full device-resolution layer.
export function confettiBufferSize(width: number, height: number) {
  const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (width * height)));
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

interface ConfettiOptions {
  requestFrame?: (callback: FrameRequestCallback) => number;
  cancelFrame?: (id: number) => void;
  random?: () => number;
}

export function playConfetti(canvas: HTMLCanvasElement, onFinish?: () => void, {
  requestFrame = callback => requestAnimationFrame(callback),
  cancelFrame = id => cancelAnimationFrame(id),
  random = Math.random,
} : ConfettiOptions = {}) {
  const context = canvas.getContext?.('2d');
  if (!context) return null;
  const ctx: CanvasRenderingContext2D = context;
  canvas.hidden = false;
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (width <= 0 || height <= 0) { canvas.hidden = true; return null; }
  const buffer = confettiBufferSize(width, height);
  canvas.width = buffer.width; canvas.height = buffer.height;
  const sx = buffer.width / width, sy = buffer.height / height;
  const between = (min: number, max: number) => min + random() * (max - min);
  const particles = Array.from({length:PARTICLE_COUNT}, (_, i) => {
    const burst = i >= RAIN_COUNT, side = i % 2 === 0 ? 1 : -1;
    return {
      burst, color: COLORS[i % COLORS.length],
      shape: i % 7 === 0 ? 'star' : i % 3 === 0 ? 'dot' : 'ribbon',
      size: between(8, 14), angle: between(0, Math.PI * 2),
      spin: side * between(Math.PI * 2, Math.PI * 5),
      phase: between(0, Math.PI * 2),
      x: burst ? (side === 1 ? .07 : .93) * width : (i + random()) * width / RAIN_COUNT,
      drift: width * (burst ? side * between(.15, .73) : between(-.10, .10)),
      rise: between(.45, .83),
      delay: burst ? between(0, .12) : between(-.9, .2),
      duration: between(2.3, 2.8),
    };
  });

  let frame: number | null = null, start: number | null = null, lastPaint: number | null = null, stopped = false;
  function stop() {
    if (stopped) return;
    stopped = true;
    if (frame !== null) cancelFrame(frame);
    frame = null;
    canvas.hidden = true;
    // Release the full-screen backing buffer when idle.
    canvas.width = canvas.height = 1;
  }
  function paint(timestamp: number) {
    frame = null;
    if (stopped) return;
    if (start === null) start = timestamp;
    if (timestamp - start >= DURATION_MS) {
      stop();
      onFinish?.();
      return;
    }
    // Limit painting to roughly 60 fps on high-refresh screens. Motion is
    // based on wall-clock time, so a dropped frame never slows the animation.
    if (lastPaint === null || timestamp - lastPaint >= 14) {
      lastPaint = timestamp;
      const elapsed = (timestamp - start) / 1000;
      ctx.setTransform(1,0,0,1,0,0);
      ctx.clearRect(0, 0, buffer.width, buffer.height);
      for (const p of particles) {
        const t = (elapsed - p.delay) / p.duration;
        if (t < 0 || t >= 1) continue;
        const x = p.x + p.drift * (p.burst ? 1 - (1-t)**1.8 : t)
          + Math.sin(p.phase + t * 9) * 7;
        const y = p.burst
          ? height * (.72 - p.rise * 4 * t * (1-t) + .42*t)
          : -p.size + (height + p.size*2) * t;
        if (x < -p.size || x > width+p.size || y < -p.size || y > height+p.size) continue;
        const angle = p.angle + p.spin * t;
        const sin = Math.sin(angle), cos = Math.cos(angle);
        const flutter = p.shape === 'ribbon' ? .35 + .65*Math.abs(Math.sin(p.phase + t*14)) : 1;
        // One 2D transform per piece. No filters, 3D layers or CSS clipping.
        ctx.setTransform(sx*cos*flutter, sy*sin*flutter, -sx*sin, sy*cos, sx*x, sy*y);
        ctx.globalAlpha = Math.min(1, (1-t)*5, p.burst ? t*14 : 1);
        ctx.fillStyle = p.color;
        if (p.shape === 'dot') {
          ctx.beginPath(); ctx.arc(0,0,p.size*.46,0,Math.PI*2); ctx.fill();
        } else if (p.shape === 'star') {
          ctx.beginPath();
          STAR.forEach(([x,y], i) => {
            if (i === 0) ctx.moveTo(x*p.size*1.3,y*p.size*1.3);
            else ctx.lineTo(x*p.size*1.3,y*p.size*1.3);
          });
          ctx.closePath(); ctx.fill();
        } else {
          ctx.fillRect(-p.size*.39,-p.size*.68,p.size*.78,p.size*1.36);
        }
      }
      ctx.globalAlpha = 1;
    }
    frame = requestFrame(paint);
  }
  frame = requestFrame(paint);
  return stop;
}

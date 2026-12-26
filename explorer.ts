// Short, purely visual poses. Never modify the game's collision geometry.
export class ExplorerMotion {
  private grabAt = -Infinity;
  private releaseAt = -Infinity;
  private blinkAt = -Infinity;
  private hintAt = -Infinity;
  private bumpAt = -Infinity;
  private x = 0;
  private y = 0;
  private bumpX = false;
  reset() {
    this.grabAt = this.releaseAt = this.blinkAt = this.hintAt = this.bumpAt = -Infinity;
    this.x = this.y = 0;
    this.bumpX = false;
  }
  constructor() { this.reset(); }
  grab(now: number) { this.grabAt = now; this.releaseAt = this.blinkAt = -Infinity; }
  release(now: number) { this.releaseAt = now; this.bumpAt = -Infinity; }
  blink(now: number) { this.blinkAt = now; }
  hint(now: number) { this.hintAt = now; }
  look(dx: number, dy: number) {
    const distance = Math.hypot(dx, dy);
    if (distance > .005) { this.x = dx / distance; this.y = dy / distance; }
  }
  bump(now: number, dx: number, dy: number) {
    if (now - this.bumpAt < 450 || Math.hypot(dx, dy) < .3) return;
    this.bumpX = Math.abs(dx) > Math.abs(dy);
    this.bumpAt = now;
  }
  pose(now: number, held: boolean, enabled: boolean, won: boolean) {
    const pose = { sx: 1, sy: 1, blink: false, x: 0, y: 0, sparkle: 0, active: false };
    if (!enabled || won) return pose;
    const age = (t: number) => Math.max(0, now - t);
    const pulse = (t: number, duration: number) => age(t) < duration ? Math.sin(Math.PI * age(t) / duration) : 0;
    pose.x = this.x; pose.y = this.y;
    if (held) {
      const grab = pulse(this.grabAt, 180);
      pose.sx = pose.sy = 1.04 + .045 * grab;
      const bump = pulse(this.bumpAt, 170);
      if (this.bumpX) { pose.sx -= .10 * bump; pose.sy += .035 * bump; }
      else { pose.sy -= .10 * bump; pose.sx += .035 * bump; }
      pose.active = age(this.grabAt) < 180 || age(this.bumpAt) < 170;
    } else {
      const bounce = pulse(this.releaseAt, 280);
      pose.sx = 1 + .07 * bounce; pose.sy = 1 - .085 * bounce;
      pose.blink = age(this.blinkAt) < 130;
      pose.active = age(this.releaseAt) < 280 || pose.blink;
    }
    if (age(this.hintAt) < 600) {
      pose.sparkle = pulse(this.hintAt, 600);
      pose.active = true;
    }
    return pose;
  }
}

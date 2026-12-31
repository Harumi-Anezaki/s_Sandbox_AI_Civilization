import type { Frame } from '../../shared/protocol.ts';
import type { Pile } from '../../shared/types.ts';
import { drawGlow, ellipse, rgb, TILT, type Ctx } from './space.ts';

/** 星のかけら。空から流れ星として落ち、地面で光り続ける。 */

const FLIGHT = 1.25;
const ICE = rgb('#a9dcff');
const GOLD = rgb('#ffe7a6');

interface Meteor {
  pile: Pile;
  born: number;
  landed: boolean;
}

export class Stardust {
  #seen: Set<number> | null = null;
  #meteors: Meteor[] = [];
  /** 地面に着いた瞬間に知らせる */
  onLand: (pile: Pile) => void = () => {};

  reset(): void {
    this.#seen = null;
    this.#meteors = [];
  }

  /** 新しく現れたかけらだけを、流れ星にする。画面を開いた時からある物は、落とし直さない */
  update(frame: Frame, time: number): void {
    if (this.#seen) for (const pile of frame.piles) if (!this.#seen.has(pile.id)) this.#meteors.push({ pile, born: time, landed: false });
    this.#seen = new Set(frame.piles.map((p) => p.id));
  }

  /** まだ空にあるので、地面には描かないもの */
  get falling(): Set<number> {
    return new Set(this.#meteors.filter((m) => !m.landed).map((m) => m.pile.id));
  }

  drawPiles(ctx: Ctx, piles: Pile[], night: number, time: number): void {
    const { falling } = this;
    for (const pile of piles) {
      if (falling.has(pile.id)) continue;
      const x = pile.x;
      const y = pile.y * TILT;
      const pulse = 0.75 + Math.sin(time * 2.4 + pile.id) * 0.25;
      drawGlow(ctx, ICE, x, y - 6, 46, 0.62 * pulse + night * 0.2);
      // 遠くからでも見つけられるように、細い光の柱を立てる
      const beam = ctx.createLinearGradient(0, y - 120, 0, y);
      beam.addColorStop(0, 'rgb(190 230 255 / 0)');
      beam.addColorStop(1, `rgb(226 244 255 / ${0.5 * pulse})`);
      ctx.fillStyle = beam;
      ctx.fillRect(x - 5, y - 120, 10, 120);
      ctx.fillRect(x - 1.6, y - 120, 3.2, 120);
      for (let i = 0; i < pile.amount; i += 1) {
        const angle = i * 2.4 + pile.id;
        const r = i === 0 ? 0 : 9 + (i % 3) * 3.4;
        shard(ctx, x + Math.cos(angle) * r, y + Math.sin(angle) * r * TILT, 5.4 + (i % 3) * 1.6, Math.sin(angle * 3) * 0.4);
      }
    }
  }

  drawMeteors(ctx: Ctx, time: number): void {
    for (const m of this.#meteors) {
      const t = (time - m.born) / FLIGHT;
      const [x, y] = [m.pile.x, m.pile.y * TILT];
      if (t >= 1 && !m.landed) {
        m.landed = true;
        this.onLand(m.pile);
      }
      ctx.globalCompositeOperation = 'lighter';
      if (t < 1) {
        const from = { x: x + 560, y: y - 760 };
        const at = (k: number) => ({ x: from.x + (x - from.x) * k, y: from.y + (y - from.y) * k });
        const head = at(t * t);
        const tail = at(Math.max(0, t * t - 0.34));
        const trail = ctx.createLinearGradient(tail.x, tail.y, head.x, head.y);
        trail.addColorStop(0, 'rgb(150 205 255 / 0)');
        trail.addColorStop(1, 'rgb(255 255 255 / 0.95)');
        ctx.strokeStyle = trail;
        ctx.lineCap = 'round';
        for (const [width, alpha] of [[11, 0.28], [4, 0.9]] as const) {
          ctx.globalAlpha = alpha;
          ctx.lineWidth = width;
          ctx.beginPath();
          ctx.moveTo(tail.x, tail.y);
          ctx.lineTo(head.x, head.y);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        drawGlow(ctx, GOLD, head.x, head.y, 62, 0.95);
      } else {
        const life = Math.min(1, (t - 1) * 0.8);
        drawGlow(ctx, ICE, x, y - 8, 90 + life * 130, (1 - life) ** 2);
        ctx.globalAlpha = (1 - life) ** 2;
        ctx.strokeStyle = '#e8f8ff';
        for (const [speed, width] of [[150, 5], [96, 2.5]] as const) {
          ctx.lineWidth = width * (1 - life);
          ctx.beginPath();
          ctx.ellipse(x, y, 8 + life * speed, (8 + life * speed) * TILT, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    this.#meteors = this.#meteors.filter((m) => time - m.born < FLIGHT * 2.4);
  }
}

/** 角ばった結晶を1つ描く。光る面と陰の面を並べて、立体に見せる */
function shard(ctx: Ctx, x: number, y: number, size: number, lean: number): void {
  ctx.fillStyle = 'rgb(20 40 80 / 0.25)';
  ellipse(ctx, x, y + 1, size * 0.7, size * 0.35);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(lean);
  const w = size * 0.46;
  const h = size * 1.75;
  for (const [points, color] of [
    [[[-w, -h * 0.3], [0, -h], [0, 0]], '#eafaff'],
    [[[0, -h], [w, -h * 0.34], [0, 0]], '#8fcdf5'],
    [[[-w * 0.2, -h * 0.5], [0, -h], [w * 0.5, -h * 0.4]], '#fff3c9'],
  ] as const) {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const [px, py] of points) ctx.lineTo(px, py);
    ctx.fill();
  }
  ctx.restore();
}

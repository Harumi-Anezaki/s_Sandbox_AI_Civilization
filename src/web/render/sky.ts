import { Clouds } from './clouds.ts';
import type { Daylight } from './daylight.ts';
import { cloudNoise, css, ellipse, makeCanvas, mixRgb, ramp, rgb, scatter, type Ctx } from './space.ts';

/** 島のまわりの空。空の色・太陽と月・星・雲海を描く。座標は画面のピクセル。 */

const WHITE = rgb('#ffffff');

interface Star {
  /** 北極星のあたりを中心にした、距離と角度 */
  r: number;
  angle: number;
  size: number;
  blink: number;
}

const STARS: Star[] = (() => {
  const random = scatter(3);
  return Array.from({ length: 1100 }, () => ({
    r: Math.sqrt(random()) * 1.18,
    angle: random() * Math.PI * 2,
    size: 0.8 + random() ** 6 * 2.3,
    blink: random() * 6,
  }));
})();

/** 天の川。ぼんやりしているので、小さく作って引き伸ばす */
function makeMilkyWay(): HTMLCanvasElement {
  const size = 220;
  const [canvas, ctx] = makeCanvas(size, size);
  const data = ctx.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const [nx, ny] = [x / size - 0.5, y / size - 0.5];
      const across = Math.abs(nx * 0.8 - ny * 0.6 + (cloudNoise(x * 0.02, y * 0.02, 3) - 0.5) * 0.16);
      const cloudy = cloudNoise(x * 0.045 + 40, y * 0.045, 5);
      const edge = 1 - ramp(Math.hypot(nx, ny), 0.34, 0.5);
      const glow = (1 - ramp(across, 0, 0.17)) * edge * ramp(cloudy, 0.34, 0.78);
      data.data.set([176 + glow * 50, 186 + glow * 30, 255, glow * 150], (y * size + x) * 4);
    }
  }
  ctx.putImageData(data, 0, 0);
  return canvas;
}

export class Sky {
  #clouds = new Clouds();
  #milkyWay = makeMilkyWay();
  #ready = false;

  /** 島より奥にあるもの */
  drawBehind(ctx: Ctx, width: number, height: number, day: Daylight, minute: number, time: number, shift: { x: number; y: number }): void {
    this.#clouds.tint(day, !this.#ready);
    this.#ready = true;
    const sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, css(day.top));
    sky.addColorStop(0.42, css(day.middle));
    sky.addColorStop(0.72, css(day.low));
    sky.addColorStop(1, css(mixRgb(day.low, day.cloudShade, 0.75)));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);
    if (day.night > 0.02) this.#drawStars(ctx, width, height, day.night, minute, time);
    this.#drawSunOrMoon(ctx, width, height, day);
    this.#clouds.drawBehind(ctx, width, height, time, 1 - day.night * 0.35, shift);
  }

  /** 島の下のふちを包む雲と、もや */
  drawFront(ctx: Ctx, width: number, height: number, day: Daylight, time: number, shift: { x: number; y: number }, strength: number): void {
    if (strength <= 0) return;
    const color = mixRgb(day.low, day.cloud, 0.45);
    const mist = ctx.createLinearGradient(0, height * 0.86, 0, height);
    mist.addColorStop(0, css(color, 0));
    mist.addColorStop(1, css(color, (0.72 - day.night * 0.24) * strength));
    ctx.fillStyle = mist;
    ctx.fillRect(0, height * 0.86, width, height * 0.14);
    this.#clouds.drawFront(ctx, width, height, time, (0.92 - day.night * 0.3) * strength, shift);
  }

  /** 夜は10時間が20秒で過ぎる。早回しの映像のように、星空を回す */
  #drawStars(ctx: Ctx, width: number, height: number, night: number, minute: number, time: number): void {
    const pole = { x: width * 0.6, y: height * 0.08 };
    const reach = Math.hypot(width, height) * 0.78;
    const turn = (((minute + 720) % 1440) / 1440) * Math.PI * 1.3;
    ctx.save();
    ctx.translate(pole.x, pole.y);
    ctx.rotate(turn);
    ctx.globalAlpha = night * 0.85;
    ctx.drawImage(this.#milkyWay, -reach * 1.05, -reach * 1.05, reach * 2.1, reach * 2.1);
    ctx.restore();
    ctx.fillStyle = '#eef3ff';
    for (const s of STARS) {
      const angle = s.angle + turn;
      const x = pole.x + Math.cos(angle) * s.r * reach;
      const y = pole.y + Math.sin(angle) * s.r * reach;
      if (x < -4 || y < -4 || x > width + 4 || y > height) continue;
      const twinkle = s.size > 1.2 ? 0.78 + Math.sin(time * 2.4 + s.blink) * 0.22 : 0.62;
      ctx.globalAlpha = night * twinkle * (1 - (y / height) * 0.35);
      ctx.fillRect(x - s.size / 2, y - s.size / 2, s.size, s.size);
      if (s.size > 1.9) {
        ctx.globalAlpha *= 0.3;
        ctx.fillRect(x - s.size * 2.6, y - 0.4, s.size * 5.2, 0.8);
        ctx.fillRect(x - 0.4, y - s.size * 2.6, 0.8, s.size * 5.2);
      }
    }
    ctx.globalAlpha = 1;
  }

  /** 昼は右（東）から左（西）へ太陽が、夜は月が渡る */
  #drawSunOrMoon(ctx: Ctx, width: number, height: number, day: Daylight): void {
    const isMoon = day.night > 0.5;
    // 月は、左の日付や右上の文字の後ろを通らないように、真ん中の空だけを渡らせる
    const x = width * (isMoon ? 0.63 - 0.34 * day.travel : 0.97 - 0.94 * day.travel);
    const y = height * (isMoon ? 0.15 - 0.09 * Math.sin(day.travel * Math.PI) : 0.4 - 0.38 * Math.sin(day.travel * Math.PI));
    const rise = Math.min(1, Math.min(day.travel, 1 - day.travel) * 9);
    const color = isMoon ? rgb('#c9d8ff') : mixRgb(day.low, WHITE, 0.35);
    const reach = Math.max(width, height) * (isMoon ? 0.3 : 0.62);
    const glow = ctx.createRadialGradient(x, y, 0, x, y, reach);
    const strength = isMoon ? 0.42 * day.night * rise : 0.62 * (1 - day.night);
    glow.addColorStop(0, css(color, strength));
    glow.addColorStop(0.25, css(color, strength * 0.42));
    glow.addColorStop(1, css(color, 0));
    ctx.globalCompositeOperation = isMoon ? 'lighter' : 'source-over';
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'source-over';
    if (isMoon) {
      const r = Math.min(width, height) * 0.03;
      ctx.globalAlpha = rise;
      ctx.fillStyle = '#f3f1e2';
      ellipse(ctx, x, y, r, r);
      ctx.fillStyle = 'rgb(190 194 206 / 0.55)';
      for (const [dx, dy, s] of [[-0.3, -0.2, 0.24], [0.28, 0.12, 0.3], [-0.08, 0.42, 0.16], [0.2, -0.46, 0.13]] as const) ellipse(ctx, x + dx * r, y + dy * r, s * r, s * r);
      ctx.globalAlpha = 1;
    }
  }
}

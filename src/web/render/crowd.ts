import { AREAS } from '../../shared/map.ts';
import type { AgentView, Frame, PersonInfo } from '../../shared/protocol.ts';
import { lookOf } from '../theme.ts';
import { drawFigure, drawSleeper, FIGURE_HEIGHT, swing, type Pose, type Tool } from './figure.ts';
import { STAFF_LAMP } from './gear.ts';
import type { Light } from './mesh.ts';
import { ellipse, TILT, type Ctx } from './space.ts';

/** 5人のキャラ。毎秒10回届く位置の間を補って、なめらかに歩かせる。 */

const BLEND = 0.13;
const PICK_RADIUS = 34;

export interface Person extends Pose {
  name: string;
  /** マップの座標 */
  x: number;
  y: number;
}

interface Walker {
  person: Person;
  from: { x: number; y: number };
  to: { x: number; y: number };
  since: number;
  /** 前回の道具の振り。振り下ろした瞬間に、木くずを飛ばすために使う */
  swung: number;
}

function toolAt(x: number, y: number): Tool {
  const inside = ({ x: ax, y: ay, w, h }: { x: number; y: number; w: number; h: number }): boolean => x > ax - 10 && x < ax + w + 10 && y > ay - 10 && y < ay + h + 10;
  return inside(AREAS.forest) ? 'axe' : inside(AREAS.farm) ? 'sickle' : 'hand';
}

/** 会話の相手。2人は必ず横に並ぶので、話している人のうち一番近い人がそう */
export function partnerOf(agent: AgentView, frame: Frame): AgentView | null {
  const talkers = frame.agents.filter((a) => a.id !== agent.id && (a.activity === 'talking' || a.activity === 'waiting'));
  const far = (a: AgentView): number => Math.hypot(a.x - agent.x, a.y - agent.y);
  return talkers.sort((a, b) => far(a) - far(b))[0] ?? null;
}

/** 村の集まりで話している人は、会話と同じ身ぶりで描く */
export function shownActivity(a: AgentView): AgentView['activity'] {
  return a.activity === 'meeting' && a.bubble && a.bubble.tone !== 'wait' ? 'talking' : a.activity;
}

export class Crowd {
  #walkers = new Map<string, Walker>();
  #infos = new Map<string, PersonInfo>();
  #selected: string | null = null;
  onStrike: (person: Person) => void = () => {};

  reset(people: PersonInfo[]): void {
    this.#infos = new Map(people.map((p) => [p.id, p]));
    this.#walkers.clear();
  }

  select(id: string | null): void {
    this.#selected = id;
  }

  update(frame: Frame, time: number): void {
    frame.agents.forEach((a, seed) => {
      const info = this.#infos.get(a.id);
      if (!info) return;
      const old = this.#walkers.get(a.id);
      const here = old ? { x: old.person.x, y: old.person.y } : { x: a.x, y: a.y };
      const [dx, dy] = [a.x - here.x, a.y - here.y];
      const moving = Math.hypot(dx, dy) > 0.8;
      // 上へ歩く時と、掲示板を読む時は、背中を見せる
      const back = moving ? dy < 0 && Math.abs(dy) > Math.abs(dx) * 1.15 : a.activity === 'reading';
      this.#walkers.set(a.id, {
        person: {
          id: a.id, name: info.name, job: info.job, facing: a.facing, activity: shownActivity(a), hunger: a.hunger,
          x: here.x, y: here.y, stride: old?.person.stride ?? 0, moving, back, tool: toolAt(a.x, a.y), seed: seed * 1.7,
        },
        from: here, to: { x: a.x, y: a.y }, since: time, swung: old?.swung ?? 0,
      });
    });
  }

  step(time: number): void {
    for (const w of this.#walkers.values()) {
      const p = w.person;
      const t = Math.min(1, (time - w.since) / BLEND);
      const [x, y] = [w.from.x + (w.to.x - w.from.x) * t, w.from.y + (w.to.y - w.from.y) * t];
      p.stride += Math.hypot(x - p.x, y - p.y) * 0.21;
      p.x = x;
      p.y = y;
      if (p.activity !== 'gathering' || p.tool === 'hand') continue;
      const now = swing(time, p.seed);
      if (now === 1 && w.swung < 1) this.onStrike(p);
      w.swung = now;
    }
  }

  get people(): Person[] {
    return [...this.#walkers.values()].map((w) => w.person);
  }

  find(id: string): Person | null {
    return this.#walkers.get(id)?.person ?? null;
  }

  /** 平面の座標の近くにいるキャラ */
  at(point: { x: number; y: number }): string | null {
    let best: string | null = null;
    let nearest = PICK_RADIUS;
    for (const { person: p } of this.#walkers.values()) {
      const d = Math.hypot(p.x - point.x, p.y * TILT - 24 - point.y);
      if (d < nearest) [nearest, best] = [d, p.id];
    }
    return best;
  }

  /** 語り部のつえの灯りの位置。眠っている間は消す */
  get staffLamp(): { x: number; y: number } | null {
    const p = this.people.find((q) => q.job === 'storyteller');
    if (!p || p.activity === 'sleeping' || !['idle', 'walking', 'reading', 'waiting', 'meeting'].includes(p.activity)) return null;
    return { x: p.x + STAFF_LAMP.x * p.facing, y: p.y * TILT + STAFF_LAMP.y };
  }

  drawShadows(ctx: Ctx, light: Light): void {
    const [sx, sy, sz] = light.sun;
    const height = Math.max(0.34, sz);
    const tall = FIGURE_HEIGHT * 1.12;
    ctx.lineCap = 'round';
    ctx.strokeStyle = ctx.fillStyle = '#000';
    for (const p of this.people) {
      const y = p.y * TILT;
      ellipse(ctx, p.x, y, p.activity === 'sleeping' ? 29 : 14.5, p.activity === 'sleeping' ? 9 : 6);
      if (p.activity === 'sleeping') continue;
      const tip = { x: p.x - (sx / height) * tall, y: y - (sy / height) * tall * TILT };
      const neck = { x: p.x + (tip.x - p.x) * 0.5, y: y + (tip.y - y) * 0.5 };
      ctx.lineWidth = 19;
      ctx.beginPath();
      ctx.moveTo(p.x, y - 2);
      ctx.lineTo(neck.x, neck.y);
      ctx.stroke();
      ctx.lineWidth = 21;
      ctx.beginPath();
      ctx.moveTo(p.x + (tip.x - p.x) * 0.68, y + (tip.y - y) * 0.68);
      ctx.lineTo(tip.x, tip.y);
      ctx.stroke();
    }
  }

  /** 選んだキャラの足元に出す、回る輪 */
  drawRing(ctx: Ctx, time: number): void {
    const p = this.#selected ? this.find(this.#selected) : null;
    if (!p) return;
    const look = lookOf(p.id);
    ctx.save();
    ctx.translate(p.x, p.y * TILT);
    ctx.scale(1, TILT);
    ctx.rotate(time * 0.7);
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#ffffff';
    ctx.setLineDash([15, 9.2]);
    ctx.beginPath();
    ctx.arc(0, 0, 23.1 + Math.sin(time * 3) * 0.8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = look.coatLight;
    ellipse(ctx, 0, 0, 19, 19);
    ctx.restore();
  }

  layers(time: number, light: Light): { y: number; draw: (ctx: Ctx) => void }[] {
    return this.people.map((p) => ({
      y: p.y,
      draw: (ctx: Ctx): void => {
        ctx.save();
        ctx.translate(p.x, p.y * TILT);
        (p.activity === 'sleeping' ? drawSleeper : drawFigure)(ctx, p, time, light.sun[0]);
        ctx.restore();
      },
    }));
  }
}

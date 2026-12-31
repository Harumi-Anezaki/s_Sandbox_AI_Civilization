import type { Area, Vec } from '../../shared/types.ts';
import { FAINT_HUNGER, WALK_SPEED } from '../../shared/balance.ts';
import { MAP } from '../../shared/map.ts';
import { clamp, rand, type Agent, type Step, type World } from './state.ts';

const PERSONAL_SPACE = 26;
const EDGE = 16;

function walkSpeed(agent: Agent): number {
  return agent.hunger >= FAINT_HUNGER ? WALK_SPEED / 2 : WALK_SPEED;
}

export function distance(a: Vec, b: Vec): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** to へ向かって dt 秒ぶん歩く。着いたら true */
export function walkTowards(agent: Agent, to: Vec, dt: number): boolean {
  const dx = to.x - agent.position.x;
  const dy = to.y - agent.position.y;
  const left = Math.hypot(dx, dy);
  const step = walkSpeed(agent) * dt;
  if (Math.abs(dx) > 1) agent.facing = dx > 0 ? 1 : -1;
  if (left <= Math.max(step, 4)) return true;
  agent.position.x += (dx / left) * step;
  agent.position.y += (dy / left) * step;
  return false;
}

/**
 * 歩く手順を作る。ほかのキャラに押されて着けない時に止まり続けないよう、
 * かかるはずの時間の2倍を過ぎたら、着いたことにする。
 */
export function walkStep(agent: Agent, to: Vec): Step {
  return { kind: 'walk', to, seconds: (distance(agent.position, to) / walkSpeed(agent)) * 2 + 2 };
}

export function randomSpot(world: World, area: Area, margin = 34): Vec {
  return {
    x: area.x + margin + rand(world) * (area.w - margin * 2),
    y: area.y + margin + rand(world) * (area.h - margin * 2),
  };
}

/** 重なったキャラを、少しずつ離す */
export function keepApart(world: World, dt: number): void {
  for (let i = 0; i < world.agents.length; i += 1) {
    for (let j = i + 1; j < world.agents.length; j += 1) {
      const a = world.agents[i]!;
      const b = world.agents[j]!;
      if (a.activity === 'sleeping' || b.activity === 'sleeping') continue;
      const d = distance(a.position, b.position);
      if (d >= PERSONAL_SPACE) continue;
      // 完全に重なっている時は、横に離す
      const nx = d > 0.01 ? (b.position.x - a.position.x) / d : 1;
      const ny = d > 0.01 ? (b.position.y - a.position.y) / d : 0;
      const push = (PERSONAL_SPACE - d) * Math.min(1, dt * 3);
      a.position.x -= nx * push;
      a.position.y -= ny * push;
      b.position.x += nx * push;
      b.position.y += ny * push;
    }
  }
  for (const agent of world.agents) {
    agent.position.x = clamp(agent.position.x, EDGE, MAP.width - EDGE);
    agent.position.y = clamp(agent.position.y, EDGE + 14, MAP.height - EDGE);
  }
}

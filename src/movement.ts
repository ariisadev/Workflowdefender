import { MOVE, WALL_HEIGHT } from './config.ts';
import { moveCircle } from './map.ts';
import type { GameMap, Input, Player, Sfx } from './types.ts';

const movementStep = 1 / 240;
const landingTime = 0.25;
const eyeResponse = 16;

interface MovementState {
  jumpHeld: boolean;
  jumpBuffer: number;
  bufferedLanding: boolean;
  slideCooldown: number;
  landingRate: number;
}

const states = new WeakMap<Player, MovementState>();

export function movePlayer(
  map: GameMap, p: Player, input: Input, dt: number, opts: { danger: boolean; sfx: Sfx[] },
): void {
  let state = states.get(p);
  if (!state) {
    state = { jumpHeld: false, jumpBuffer: 0, bufferedLanding: false, slideCooldown: 0, landingRate: 1 / landingTime };
    states.set(p, state);
  }
  if (input.jump && !state.jumpHeld) state.jumpBuffer = MOVE.jumpBuffer;
  state.jumpHeld = input.jump;

  p.pitch = Math.max(-MOVE.maxPitch, Math.min(MOVE.maxPitch, p.pitch + input.pitch));
  const endAngle = p.angle + input.turn;
  if (dt <= 0) {
    p.angle = endAngle;
    return;
  }

  const steps = Math.ceil(dt / movementStep);
  const step = dt / steps;
  const startAngle = p.angle;
  const inputLength = Math.hypot(input.forward, input.strafe);
  const magnitude = Math.min(inputLength, 1);
  const forward = inputLength ? input.forward / inputLength : 0;
  const strafe = inputLength ? input.strafe / inputLength : 0;
  const cap = MOVE.runSpeed * (opts.danger ? MOVE.maxDangerSpeed : MOVE.maxHopSpeed);
  const runSpeed = Math.min(MOVE.runSpeed * p.speedMul, cap);

  const removeIntoWall = (nx: number, ny: number) => {
    const intoWall = Math.min(0, p.vx * nx + p.vy * ny);
    p.vx -= nx * intoWall;
    p.vy -= ny * intoWall;
  };

  for (let i = 0; i < steps; i++) {
    const angle = startAngle + input.turn * ((i + 1) / steps);
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const wishX = cos * forward - sin * strafe, wishY = sin * forward + cos * strafe;
    let speed = Math.hypot(p.vx, p.vy);
    const jump = p.grounded && (state.jumpBuffer > 0 || (MOVE.autoHop && input.jump));
    const slide = p.grounded && !jump && input.slide && (p.sliding
      ? speed >= MOVE.slideMinSpeed * runSpeed * 0.8
      : state.slideCooldown <= 0 && speed >= MOVE.slideMinSpeed * runSpeed);

    state.slideCooldown = Math.max(0, state.slideCooldown - step);
    if (slide && !p.sliding) {
      p.vx *= MOVE.slideBoost;
      p.vy *= MOVE.slideBoost;
      speed *= MOVE.slideBoost;
      opts.sfx.push('slide');
    }
    if (!slide && p.sliding) state.slideCooldown = MOVE.slideCooldown;
    p.sliding = slide;

    if (jump) {
      // Reward a timed press for carrying excess speed without snowballing a straight W hop.
      if (state.bufferedLanding && speed > runSpeed) {
        const boost = 1 + (1 - runSpeed / speed) * (MOVE.hopBonus - 1);
        p.vx *= boost;
        p.vy *= boost;
      }
      state.jumpBuffer = 0;
      state.bufferedLanding = false;
      p.grounded = false;
      p.vz = MOVE.jumpSpeed;
      opts.sfx.push('jump');
    }

    if (p.grounded && speed > 0) {
      const drop = p.sliding ? speed * MOVE.slideFriction : Math.max(speed, runSpeed * 0.25) * MOVE.friction;
      const scale = Math.max(0, 1 - drop * step / speed);
      p.vx *= scale;
      p.vy *= scale;
    }

    if (p.grounded && !p.sliding) {
      const dx = wishX * magnitude * runSpeed - p.vx;
      const dy = wishY * magnitude * runSpeed - p.vy;
      const remaining = Math.hypot(dx, dy);
      if (remaining > 0) {
        const scale = Math.min(1, MOVE.groundAccel * runSpeed * step / remaining);
        p.vx += dx * scale;
        p.vy += dy * scale;
      }
    } else if (magnitude > 0) {
      const wishSpeed = MOVE.airWishSpeed * magnitude;
      const remaining = wishSpeed - (p.vx * wishX + p.vy * wishY);
      const accel = Math.max(0, Math.min(remaining, MOVE.airAccel * wishSpeed * step));
      p.vx += wishX * accel;
      p.vy += wishY * accel;
    }

    speed = Math.hypot(p.vx, p.vy);
    if (speed > cap) {
      p.vx *= cap / speed;
      p.vy *= cap / speed;
    }
    const { x, y } = p;
    moveCircle(map, p, p.vx * step, p.vy * step, MOVE.radius, removeIntoWall);
    if (p.grounded) p.walked += Math.hypot(p.x - x, p.y - y);

    p.landing = Math.max(0, p.landing - state.landingRate * step);
    if (!p.grounded) {
      p.z += (p.vz - MOVE.gravity * step / 2) * step;
      p.vz -= MOVE.gravity * step;
      const ceiling = WALL_HEIGHT - MOVE.eye;
      if (p.z > ceiling) {
        p.z = ceiling;
        p.vz = Math.min(0, p.vz);
      }
      if (p.z <= 0) {
        if (p.vz <= -MOVE.jumpSpeed * 0.5) {
          p.landing = Math.max(0.4, Math.min(1, -p.vz / (MOVE.jumpSpeed * 1.4)));
          state.landingRate = p.landing / landingTime;
          opts.sfx.push('land');
        }
        state.bufferedLanding = state.jumpBuffer > 0;
        p.z = 0;
        p.vz = 0;
        p.grounded = true;
      }
    }

    const eye = p.sliding ? MOVE.slideEye : MOVE.eye;
    p.eye += (eye - p.eye) * (1 - Math.exp(-eyeResponse * step));
    if (!state.bufferedLanding) state.jumpBuffer = Math.max(0, state.jumpBuffer - step);
  }

  p.angle = endAngle;
  p.speed = Math.hypot(p.vx, p.vy) / MOVE.runSpeed;
}

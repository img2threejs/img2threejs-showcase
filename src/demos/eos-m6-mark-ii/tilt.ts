import type { Group } from 'three';

export const LCD_SWEEP = { travel: .72, dwell: 1.35, radians: Math.PI * 35 / 180 } as const;
const actions = [{ id: 'tilt-screen', label: 'Tilt Rear Screen', loop: false }] as const;
const ease = (t: number): number => t * t * (3 - 2 * t);

export function installTilt(root: Group, pivot: Group): void {
  const listeners = new Set<(active: string) => void>();
  let active = 'idle';
  let time = 0;
  let reduced = false;
  function emit(): void {
    for (const listener of listeners) listener(active);
  }
  function stop(): void {
    pivot.rotation.x = 0;
    time = 0;
    if (active === 'idle') return;
    active = 'idle';
    emit();
  }
  root.userData.sculptRuntime = {
    pivots: { rearScreen: pivot.name },
    animationController: {
      actions,
      get active() { return active; },
      play(name: string) {
        if (name !== actions[0].id) return;
        reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
        time = 0;
        pivot.rotation.x = reduced ? LCD_SWEEP.radians : 0;
        active = name;
        emit();
      },
      stop,
      subscribe(listener: (active: string) => void) {
        listeners.add(listener);
        listener(active);
        return () => listeners.delete(listener);
      },
    },
  };
  root.userData.tick = (dt: number) => {
    if (active === 'idle') return;
    time += dt;
    const { radians, travel, dwell } = LCD_SWEEP;
    if (reduced) {
      if (time >= dwell) stop();
    } else if (time < travel) {
      pivot.rotation.x = radians * ease(time / travel);
    } else if (time < travel + dwell) {
      pivot.rotation.x = radians;
    } else if (time < 2 * travel + dwell) {
      pivot.rotation.x = radians * ease(1 - (time - travel - dwell) / travel);
    } else {
      stop();
    }
  };
}

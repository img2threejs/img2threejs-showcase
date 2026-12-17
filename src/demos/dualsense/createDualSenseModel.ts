import * as T from 'three';
import { buildShells } from './shell';
import { buildConnectors, buildInputs } from './controls';
import type { Inputs } from './controls';

function part(root: T.Group, name: string, x = 0, y = 0, z = 0): T.Group {
  const group = new T.Group();
  group.name = name;
  group.position.set(x, y, z);
  root.add(group);
  return group;
}

const actions = [
  { id: 'keys', label: 'Press keys', loop: false, duration: 3.65 },
  { id: 'sticks', label: 'Sweep sticks', loop: false, duration: 2.75 },
  { id: 'triggers', label: 'Pull triggers', loop: false, duration: 2.45 },
] as const;

function pulse(t: number, peak: number, span: number): number {
  const u = Math.abs(t - peak) / span;
  return u >= 1 ? 0 : .5 + .5 * Math.cos(Math.PI * u);
}

function attachAnimation(root: T.Group, { keys, sticks, triggers, bumpers }: Inputs): void {
  const order = [4, 5, 6, 7, 0, 1, 2, 3, 8, 9, 10, 11];
  const listeners = new Set<(id: string) => void>();
  let active: (typeof actions)[number] | undefined;
  let t = 0;
  const notify = () => { for (const listener of listeners) listener(active?.id ?? 'idle'); };
  const rest = () => {
    for (const key of keys) key.position.z = 0;
    for (const bumper of bumpers) bumper.position.z = 0;
    for (const stick of sticks) stick.rotation.set(0, 0, 0);
    for (const trigger of triggers) trigger.rotation.x = 0;
  };
  const stop = () => {
    if (!active) return;
    rest();
    active = undefined;
    notify();
  };
  root.userData.sculptRuntime = {
    destructionGroups: {
      'Exterior shells': ['Left front shell', 'Right front shell', 'Rear shell', 'Face bridge'],
      'Front controls': ['Touch pad', 'Home', 'Mic mute', 'Create', 'Options', 'Triangle', 'Circle', 'Cross', 'Square',
        'D-pad Up', 'D-pad Right', 'D-pad Down', 'D-pad Left', 'Left stick', 'Right stick'],
      'Shoulder controls': ['Left bumper', 'Right bumper', 'Left trigger', 'Right trigger'],
    },
    animationController: {
      actions,
      get active() { return active?.id ?? 'idle'; },
      play(id: string) {
        const next = actions.find((action) => action.id === id);
        if (!next) return;
        rest();
        t = 0;
        active = next;
        notify();
      },
      stop,
      subscribe(listener: (id: string) => void) {
        listeners.add(listener);
        listener(active?.id ?? 'idle');
        return () => { listeners.delete(listener); };
      },
    },
  };
  root.userData.tick = (dt: number) => {
    if (!active || !(dt > 0)) return;
    t += dt;
    if (t >= active.duration) { stop(); return; }
    switch (active.id) {
      case 'keys':
        for (let i = 0; i < order.length; i++) keys[order[i]].position.z = -.108 * pulse(t, .21 + i * .295, .19);
        break;
      case 'sticks': {
        const phase = t / active.duration;
        const envelope = Math.sin(Math.PI * phase);
        const angle = 2 * Math.PI * phase;
        sticks[0].rotation.set(.254 * envelope * Math.sin(2 * angle), .240 * envelope * Math.cos(angle), 0);
        sticks[1].rotation.set(-.240 * envelope * Math.sin(2 * angle), -.254 * envelope * Math.cos(angle), 0);
        break;
      }
      case 'triggers':
        triggers[0].rotation.x = -.29 * Math.max(pulse(t, .41, .39), pulse(t, 1.88, .39));
        triggers[1].rotation.x = -.29 * Math.max(pulse(t, 1.08, .39), pulse(t, 1.88, .39));
        bumpers[0].position.z = -.12 * pulse(t, .68, .23);
        bumpers[1].position.z = -.12 * pulse(t, 1.42, .24);
        break;
    }
  };
}

/** Independent exterior study from supplied landmarks; hidden surfaces and travel are inferred. */
export function createDualSenseModel(): T.Group {
  const root = new T.Group();
  root.name = 'DualSense exterior';
  const left = part(root, 'Left front shell');
  const right = part(root, 'Right front shell');
  const bridge = part(root, 'Face bridge');
  const back = part(root, 'Rear shell');
  const finish = {
    front: new T.MeshPhysicalMaterial({ color: 0xdde1e8, roughness: 0.45, clearcoat: .12, clearcoatRoughness: .47 }),
    back: new T.MeshPhysicalMaterial({ color: 0xe1dacd, roughness: 0.51, clearcoat: .10, clearcoatRoughness: .52 }),
    bridge: new T.MeshPhysicalMaterial({ color: 0x11151c, roughness: 0.44, clearcoat: .21, clearcoatRoughness: .40 }),
    gasket: new T.MeshStandardMaterial({ color: 0x080a0d, roughness: 0.72 }),
    cavity: new T.MeshStandardMaterial({ color: 0x0f1218, roughness: 0.62 }),
  };
  const inputs = buildInputs((name, x, y, z) => part(root, name, x, y, z), bridge, [left, right]);
  const ports = buildConnectors(back, inputs.holes, finish.cavity);
  buildShells({ left, right, bridge, back }, finish, inputs.holes, ports);
  attachAnimation(root, inputs);
  return root;
}

export function installDualSenseLights(scene: T.Scene): void {
  scene.add(new T.HemisphereLight(0xeaf2ff, 0x9da8b9, 1.05));
  const lights = [
    { color: 0xfff4e7, intensity: 2.00, position: [-8, 13, 16] },
    { color: 0xc3dcff, intensity: 0.84, position: [9, -2, 9] },
    { color: 0xe8f0ff, intensity: 1.70, position: [3, 7, -11] },
  ];
  for (const { color, intensity, position } of lights) {
    const light = new T.DirectionalLight(color, intensity);
    light.position.fromArray(position);
    scene.add(light);
  }
}

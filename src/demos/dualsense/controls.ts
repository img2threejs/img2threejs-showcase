import * as T from 'three';
import { deck, ellipse, front, mesh, plate, rear, rectangle, rounded, strips } from './shell';
import type { Height, Loop, Openings, Port } from './shell';

export const sideNames = ['Left', 'Right'] as const;
const sides = [-1, 1] as const;
const tau = 2 * Math.PI;

type Material = T.Material;
type Mount = (name: string, x: number, y: number, z: number) => T.Group;
export type Inputs = {
  keys: T.Group[];
  sticks: T.Group[];
  triggers: T.Group[];
  bumpers: T.Group[];
  holes: Openings;
};

function moveLoop(loop: Loop, x: number, y: number, scale = 1, angle = 0): Loop {
  const c = Math.cos(angle) * scale, s = Math.sin(angle) * scale;
  return loop.map((p) => new T.Vector2(x + c * p.x - s * p.y, y + s * p.x + c * p.y));
}

function pivot(part: T.Group): T.Group {
  const motion = new T.Group();
  part.add(motion);
  return motion;
}

function orient(part: T.Group, height: Height, x: number, y: number, sign = 1): void {
  const h = height(x, y);
  const step = .02;
  const n = new T.Vector3(h - height(x + step, y), h - height(x, y + step), step).multiplyScalar(sign).normalize();
  part.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), n);
}

function molded(parent: T.Group, loop: Loop, base: number, top: number, bevel: number, material: Material, detail = false, crown = 0): void {
  const ccw = T.ShapeUtils.isClockWise(loop) ? loop.slice().reverse() : loop;
  const centre = new T.Vector2();
  for (const p of ccw) centre.add(p);
  centre.multiplyScalar(1 / ccw.length);
  const inset = (distance: number): Loop => ccw.map((p) => {
    const d = p.clone().sub(centre);
    return centre.clone().add(d.setLength(Math.max(d.length() - distance, d.length() * .7)));
  });
  const crownLoop = inset(bevel);
  let radius = 0;
  for (const point of crownLoop) radius = Math.max(radius, centre.distanceTo(point));
  const rise: Height = (x, y) => top + crown * (1 - ((x - centre.x) ** 2 + (y - centre.y) ** 2) / radius ** 2);
  const at = (points: Loop, z: Height) => points.map(({ x, y }) => new T.Vector3(x, y, z(x, y)));
  mesh(parent, strips([
    at(inset(bevel * .42), () => base),
    at(ccw, () => base + bevel * .36),
    at(ccw, () => top - bevel),
    at(inset(bevel * .26), (x, y) => rise(x, y) - bevel * .28),
    at(crownLoop, rise),
  ]), material, detail);
  mesh(parent, plate(crownLoop, [], rise, 1, crown ? 2 : 0), material, detail);
  mesh(parent, plate(inset(bevel * .42), [], () => base, -1, 0), material, true);
}

function trace(parent: T.Group, points: readonly (readonly [number, number])[], width: number, height: Height, material: Material, sign = 1): void {
  const vertices: number[] = [], indices: number[] = [];
  const push = (x: number, y: number) => vertices.push(x, y, height(x, y));
  for (let i = 0; i < points.length; i++) {
    const [x, y] = points[i];
    const [a, b] = points[Math.max(0, i - 1)], [c, d] = points[Math.min(i + 1, points.length - 1)];
    const len = Math.hypot(c - a, d - b);
    const dx = (d - b) * width / (2 * len), dy = (a - c) * width / (2 * len);
    push(x + dx, y + dy);
    push(x - dx, y - dy);
    if (i > 0) {
      const j = 2 * i;
      if (sign > 0) indices.push(j - 2, j, j - 1, j - 1, j, j + 1);
      else indices.push(j - 2, j - 1, j, j - 1, j + 1, j);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  mesh(parent, geometry, material, true);
}

function revolved(parent: T.Group, points: readonly (readonly [number, number])[], material: Material, detail = false): T.Mesh {
  const lathe = new T.LatheGeometry(points.map(([r, z]) => new T.Vector2(r, z)), 64);
  lathe.rotateX(Math.PI / 2);
  return mesh(parent, lathe, material, detail);
}

const faceKeys = [
  { label: 'Triangle', dx: 0, dy: 1.23, glyph: [[0, .187], [-.19, -.145], [.19, -.145], [0, .187]] },
  { label: 'Circle', dx: 1.23, dy: 0, glyph: Array.from({ length: 37 }, (_, i) => [.169 * Math.cos(tau * i / 36), .169 * Math.sin(tau * i / 36)]) },
  { label: 'Cross', dx: 0, dy: -1.23, glyph: [[-.139, -.139], [.139, .139]] },
  { label: 'Square', dx: -1.23, dy: 0, glyph: [[-.153, -.153], [.153, -.153], [.153, .153], [-.153, .153], [-.153, -.153]] },
] as const;

export function buildInputs(mount: Mount, bridge: T.Group, wings: readonly [T.Group, T.Group]): Inputs {
  const holes: Openings = { left: [], right: [], bridge: [], back: [] };
  const keys: T.Group[] = [], sticks: T.Group[] = [], triggers: T.Group[] = [], bumpers: T.Group[] = [];
  const plastic = new T.MeshPhysicalMaterial({ color: 0x1b1e25, roughness: .39, clearcoat: .20, clearcoatRoughness: .37 });
  const rubber = new T.MeshStandardMaterial({ color: 0x101318, roughness: .84 });
  const dimples = new T.MeshStandardMaterial({ color: 0x292f38, roughness: .89 });
  const glyph = new T.MeshStandardMaterial({ color: 0x313b49, roughness: .72 });
  const menuGlyph = new T.MeshStandardMaterial({ color: 0x4d5864, roughness: .69 });
  const substrate = new T.MeshStandardMaterial({ color: 0xcbd2da, roughness: .34, metalness: .09 });
  const glass = new T.MeshPhysicalMaterial({ color: 0xe3e9ed, roughness: .15, clearcoat: .76,
    clearcoatRoughness: .12, transparent: true, opacity: .34, depthWrite: false });
  const white = new T.MeshPhysicalMaterial({ color: 0xe8ecf1, roughness: .49, clearcoat: .12, clearcoatRoughness: .48 });
  const blue = new T.MeshStandardMaterial({ color: 0x174c83, emissive: 0x061c39, emissiveIntensity: .34, metalness: .46, roughness: .27 });

  // A single swept touch plate inside its own recess, with cold light guides riding its edge.
  const panelLoop = rounded([[-2.80, -1.39], [2.80, -1.39], [3.39, 1.38], [-3.39, 1.38]], .34, 10);
  const panelY = 3.79, panelZ = deck(0, panelY) - .028;
  holes.bridge.push({ loop: moveLoop(panelLoop, 0, panelY, 1.018), depth: .24, floorDivisions: 2 });
  const touch = mount('Touch pad', 0, panelY, panelZ);
  molded(touch, panelLoop, -.14, .16, .10, white, false, .025);
  for (const side of sides) {
    trace(touch, [[side * 2.76, -1.22], [side * 2.83, -.85], [side * 2.99, -.13], [side * 3.14, .60], [side * 3.27, 1.12]],
      .042, (x, y) => deck(x, y + panelY) - panelZ + .023, blue);
  }

  // Separate, low D-pad keys. Each key and its matching hole are transformed from one footprint.
  const directional = rounded([[-.24, -.28], [0, -.41], [.24, -.28], [.36, .33], [-.36, .33]], .090);
  const dpadHole = moveLoop(directional, 0, 0, 1.13);
  const xD = -5.18, yD = 2.88;
  for (const [i, label] of ['Up', 'Right', 'Down', 'Left'].entries()) {
    const a = -i * Math.PI / 2;
    const x = xD - .70 * Math.sin(a), y = yD + .70 * Math.cos(a);
    holes.left.push({ loop: moveLoop(dpadHole, x, y, 1, a), depth: .29 });
    const key = mount(`D-pad ${label}`, x, y, front(x, y) - .035);
    orient(key, front, x, y);
    const motion = pivot(key);
    motion.rotation.z = a;
    keys.push(motion);
    molded(motion, directional, -.18, .088, .050, substrate);
    trace(motion, [[-.105, -.026], [0, .086], [.105, -.026]], .046, () => .092, glyph);
    molded(motion, moveLoop(directional, 0, 0, 1.013), .064, .162, .047, glass, true, .013);
  }

  for (const { label, dx, dy, glyph: shape } of faceKeys) {
    const x = 5.16 + dx * (dx > 0 ? .77 : .89), y = 2.88 + dy * .89;
    holes.right.push({ loop: ellipse(x, y, .495), depth: .29 });
    const key = mount(label, x, y, front(x, y) - .045);
    orient(key, front, x, y);
    const motion = pivot(key);
    keys.push(motion);
    revolved(motion, [[.001, -.21], [.391, -.21], [.444, -.173], [.448, .045], [.384, .085], [.001, .085]], substrate);
    trace(motion, shape as readonly (readonly [number, number])[], .053, () => .091, glyph);
    if (label === 'Cross') trace(motion, [[-.139, .139], [.139, -.139]], .053, () => .092, glyph);
    revolved(motion, [[.430, .049], [.464, .066], [.474, .112], [.469, .151], [.425, .199], [.365, .215], [.18, .225], [.001, .227]], glass, true);
  }

  for (const [i, side] of sides.entries()) {
    const x = side * 3.84, y = 3.94, tilt = -side * .19;
    const menuLoop = rectangle(0, 0, .24, .61, .16);
    holes[i === 0 ? 'left' : 'right'].push({ loop: moveLoop(menuLoop, x, y, 1.26, tilt), depth: .21 });
    const key = mount(i === 0 ? 'Create' : 'Options', x, y, front(x, y) - .024);
    orient(key, front, x, y);
    const motion = pivot(key);
    motion.rotation.z = tilt;
    keys.push(motion);
    molded(motion, menuLoop, -.126, .095, .050, substrate, false, .016);
    if (side === -1) {
      trace(key, [[-.14, .46], [-.21, .59]], .026, () => .039, menuGlyph);
      trace(key, [[0, .49], [0, .66]], .026, () => .042, menuGlyph);
      trace(key, [[.14, .46], [.21, .59]], .026, () => .040, menuGlyph);
    } else {
      for (const h of [.47, .55, .63]) trace(key, [[-.127, h], [.127, h]], .024, () => .049, menuGlyph);
    }
  }

  // Offset rows are blind speaker bores: holes in the bridge, not drawn black dots.
  for (const [count, y] of [[5, 2.00], [4, 1.80]] as const) {
    for (let i = 0; i < count; i++) holes.bridge.push({ loop: ellipse((i - (count - 1) / 2) * .224, y, .065, .065, 16), depth: .145 });
  }
  const homeLoop = rectangle(0, 0, .62, .48, .21);
  const home = mount('Home', 0, 1.03, deck(0, 1.03) - .016);
  holes.bridge.push({ loop: moveLoop(homeLoop, 0, 1.03, 1.14), depth: .17 });
  const homeMotion = pivot(home);
  keys.push(homeMotion);
  molded(homeMotion, homeLoop, -.12, .104, .065, plastic, false, .021);
  const silver = new T.MeshStandardMaterial({ color: 0x9da9b8, roughness: .46, metalness: .35 });
  trace(homeMotion, [[-.131, .008], [0, .103], [.131, .008]], .026, () => .129, silver);
  trace(homeMotion, [[-.102, .029], [-.102, -.083], [-.032, -.083], [-.032, -.018], [.032, -.018],
    [.032, -.083], [.102, -.083], [.102, .029]], .023, () => .129, silver);
  const muteLoop = rectangle(0, 0, .52, .215, .107);
  const muteY = .23;
  holes.bridge.push({ loop: moveLoop(muteLoop, 0, muteY, 1.18), depth: .16 });
  const mute = pivot(mount('Mic mute', 0, muteY, deck(0, muteY) - .03));
  keys.push(mute);
  molded(mute, muteLoop, -.095, .081, .039, substrate);
  const indicator = new T.MeshStandardMaterial({ color: 0x713919, roughness: .38, emissive: 0x9b4214, emissiveIntensity: .29 });
  trace(mute, [[-.081, 0], [.081, 0]], .022, () => .084, indicator);
  trace(bridge, [[-.050, -.19], [-.050, -.25], [0, -.279], [.050, -.25], [.050, -.19]],
    .018, (x, y) => deck(x, y) + .008, silver);
  trace(bridge, [[0, -.278], [0, -.33]], .018, (x, y) => deck(x, y) + .008, silver);

  // Separate joystick knob, spherical skirt, socket-centered pivot and fixed deep-blue race.
  const dotGeometry = new T.SphereGeometry(1, 6, 4);
  const dot = new T.Object3D();
  for (const [i, side] of sides.entries()) {
    const x = side * 2.93, y = 1.00, top = deck(x, y);
    holes.bridge.push({ loop: ellipse(x, y, .962, .962, 56), depth: .55 });
    const rim = revolved(bridge, [[.910, -.14], [.910, -.016], [.924, .014], [.948, .022], [.970, .003], [.978, -.032]], blue, true);
    rim.position.set(x, y, top);
    const socket = mount(`${sideNames[i]} stick`, x, y, top - .34);
    const motion = pivot(socket);
    sticks.push(motion);
    revolved(motion, [[.001, -.13], [.42, -.135], [.57, -.038], [.67, .095], [.70, .235], [.65, .369],
      [.52, .46], [.346, .52], [.27, .56], [.26, 1.02], [.41, 1.095]], plastic);
    revolved(motion, [[.001, 1.08], [.43, 1.08], [.62, 1.133], [.757, 1.224], [.811, 1.33], [.808, 1.453],
      [.775, 1.522], [.748, 1.541], [.679, 1.555], [.584, 1.538], [.462, 1.486], [.270, 1.442], [.001, 1.420]], rubber);
    revolved(motion, [[.782, 1.498], [.789, 1.520], [.772, 1.544], [.744, 1.551], [.729, 1.550]], blue, true);
    const rows = [
      { r: .662, z: 1.559, count: 34, radius: .030 }, { r: .558, z: 1.530, count: 29, radius: .030 },
      { r: .446, z: 1.486, count: 23, radius: .030 }, { r: .337, z: 1.461, count: 18, radius: .028 },
      { r: .225, z: 1.439, count: 11, radius: .029 }, { r: .112, z: 1.430, count: 6, radius: .027 },
      { r: .811, z: 1.439, count: 44, radius: .023 }, { r: .814, z: 1.362, count: 44, radius: .023 },
    ];
    const tactile = new T.InstancedMesh(dotGeometry, dimples, rows.reduce((sum, row) => sum + row.count, 0));
    let at = 0;
    for (const [row, { r, z, count, radius }] of rows.entries()) {
      for (let j = 0; j < count; j++) {
        const a = (j + (row % 2) / 2) * tau / count;
        dot.position.set(r * Math.cos(a), r * Math.sin(a), z);
        dot.scale.set(radius, radius, row < 6 ? radius * .46 : radius);
        dot.updateMatrix();
        tactile.setMatrixAt(at++, dot.matrix);
      }
    }
    tactile.userData.explodeWithParent = true;
    motion.add(tactile);
  }

  const paddle = new T.MeshPhysicalMaterial({ color: 0x16191f, roughness: .48, clearcoat: .17, clearcoatRoughness: .50 });
  // The rear shoulder falls away toward the outer grip. Keep a land between
  // the sloped well and that edge, and mirror the whole opening with the trigger.
  const triggerWell = rounded([[-.63, 3.78], [.63, 3.73], [.63, 4.13], [-.63, 4.27]], .19);
  for (const [i, side] of sides.entries()) {
    const x = side * 4.91;
    const bumperLoop = rounded([[-.91, -.42], [.92, -.39], [1.10, -.06], [.94, .36], [-.64, .48], [-.88, .30]], .23, 7);
    const reflected = bumperLoop.map(({ x, y }) => new T.Vector2(side * x * 1.12, y));
    const bumper = mount(`${sideNames[i]} bumper`, x, 5.21, -.57);
    bumper.rotation.set(-1.46, 0, side * -.115);
    const seat = new T.Group();
    seat.position.copy(bumper.position);
    seat.position.y -= .20;
    seat.quaternion.copy(bumper.quaternion);
    wings[i].add(seat);
    molded(seat, moveLoop(reflected, 0, 0, 1.045), -.37, .13, .083, plastic, true);
    const b = pivot(bumper);
    bumpers.push(b);
    molded(b, reflected, -.18, .25, .14, paddle, false, .052);
    const shoulderLetter: readonly (readonly [number, number])[] = i === 0
      ? [[-.17, .108], [-.17, -.080], [-.055, -.080]]
      : [[-.17, -.080], [-.17, .108], [-.100, .108], [-.055, .074], [-.060, .023], [-.17, .014], [-.055, -.080]];
    trace(b, shoulderLetter, .034, () => .303, silver);
    trace(b, [[.020, .043], [.083, .092], [.083, -.065]], .033, () => .303, silver);
    const triggerLoop = rounded([[-.93, -.50], [.92, -.48], [1.11, .09], [.98, .77], [.66, 1.19], [-.65, 1.14], [-1.01, .63]], .29, 9);
    const mirrored = triggerLoop.map(({ x, y }) => new T.Vector2(side * x, y));
    const y = 4.87, z = -1.86;
    holes.back.push({ loop: triggerWell.map(p => new T.Vector2(x + side * p.x, p.y)), depth: .31 });
    const owner = mount(`${sideNames[i]} trigger`, x, y, z);
    owner.rotation.set(-2.31, 0, side * -.19);
    const t = pivot(owner);
    triggers.push(t);
    molded(t, mirrored, -.16, .31, .18, paddle, false, .087);
    const crownPoint: Height = (x, y) => .40 - x * x * .082 - (y - .40) ** 2 * .069;
    trace(t, shoulderLetter.map(([x, y]) => [x, y + .445]), .033, crownPoint, silver);
    trace(t, [[.02, .53], [.082, .58], [.155, .54], [.15, .465], [.026, .32], [.18, .32]], .034, crownPoint, silver);
    const anchor = revolved(owner, [[.001, -.15], [.125, -.15], [.149, -.10], [.149, .134], [.001, .134]], plastic, true);
    anchor.rotation.y = Math.PI / 2;
  }
  return { keys, sticks, triggers, bumpers, holes };
}

export function buildConnectors(back: T.Group, holes: Openings, cavity: Material): { top: Port[]; bottom: Port[] } {
  const steel = new T.MeshStandardMaterial({ color: 0x9eabb8, metalness: .76, roughness: .31 });
  const tongue = new T.MeshStandardMaterial({ color: 0x616b75, roughness: .42 });
  const warmMetal = new T.MeshStandardMaterial({ color: 0xb49158, metalness: .63, roughness: .31 });
  const gray = new T.MeshStandardMaterial({ color: 0x858990, roughness: .77 });
  holes.back.push({ loop: rectangle(1.16, .18, .165, .39, .09), depth: .19 });
  for (const [i, width] of [.88, 1.20, .96, 1.42, .58].entries()) {
    const y = .62 - i * .138;
    trace(back, [[-.95, y], [-.95 + width, y]], i === 0 ? .031 : .019,
      (x, y) => rear(x, y) - .007, gray, -1);
  }
  const top: Port[] = [{ loop: rectangle(0, .97, 1.02, .40, .20), depth: .19, fill: steel,
    inlay: [{ loop: rectangle(0, .97, .89, .31, .15), material: cavity },
      { loop: rectangle(0, .97, .62, .063, .028), material: tongue }] }];
  const bottom: Port[] = [{ loop: ellipse(0, .98, .216, .188), depth: .162, fill: steel,
    inlay: [{ loop: ellipse(0, .98, .173, .152), material: cavity }] }];
  const contactXs = [-.73, -.49, .49, .73];
  for (const [i, color] of [0xd08255, 0xb75937, 0xb75937, 0xd08255].entries()) {
    const x = contactXs[i];
    const material = new T.MeshStandardMaterial({ color, metalness: .30, roughness: .46 });
    bottom.push({ loop: rectangle(x, .99, .148, .255, .055), depth: .106, fill: cavity,
      inlay: [{ loop: rectangle(x, .99, .103, .192, .032), material },
        { loop: rectangle(x, .99, .053, .104, .020), material: warmMetal }] });
  }
  return { top, bottom };
}

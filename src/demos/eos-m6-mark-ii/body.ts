import * as THREE from 'three';
import { disc, flutes, mesh, part, plate, softRect, turned, type Finishes } from './fabrication';

export const OPTICAL_AXIS = [7, -4, 15.6] as const;

function dial(deck: THREE.Group, label: string, x: number, z: number, radius: number,
  top: number, finish: Finishes, mode = false) {
  const group = part(deck, label, [x, top - 2.65, z]);
  mesh(group, '', disc(radius, 5.3, .48, 48), mode ? finish.steel : finish.silver);
  flutes(group, 'Dial edge milling', mode ? finish.graphite : finish.steel, 44,
    radius - .17, -.25, .48, 3.15, .44);
  mesh(group, 'Dial face', disc(radius - 1.05, .48, .18, 48), mode ? finish.graphite : finish.brushed,
    [0, 2.44, 0]).userData.explodeWithParent = true;
  if (mode) {
    flutes(group, 'Faceted mode indices', finish.ink, 9, radius - 2.25, 2.69, .51, .18, 1.65);
    const inlay = mesh(group, 'Selected index', new THREE.BoxGeometry(.62, .22, 2.3), finish.red,
      [0, 2.69, radius - 2.6]);
    inlay.userData.explodeWithParent = true;
  } else {
    mesh(group, 'Shutter release button', disc(radius * .47, 1.3, .35), finish.graphite,
      [0, 2.85, 0]).userData.explodeWithParent = true;
  }
}

function addFront(body: THREE.Group, finish: Finishes) {
  // Return-shaped grip section. The broad belly is on the operator's right, not a mirrored insert.
  const returnSection = new THREE.Shape();
  returnSection.moveTo(-59.05, -9.5)
    .quadraticCurveTo(-59.05, 12.8, -56.6, 19.5)
    .quadraticCurveTo(-53.9, 24.65, -46.3, 24.65)
    .quadraticCurveTo(-39.7, 24.65, -35.5, 22.5)
    .quadraticCurveTo(-31.5, 20.8, -29.8, 15.5)
    .quadraticCurveTo(-29.4, 13.4, -28.7, 10.4)
    .lineTo(-30.8, -9.5).closePath();
  mesh(body, 'Wrapped hand grip', plate(returnSection, 49.4, .75), finish.rubber,
    [0, -2.5, 0]).rotation.x = Math.PI / 2;
  mesh(body, 'Grip shoulder insert', softRect(23, 2.3, .48, 16.5, .43), finish.graphite,
    [-46, 23.15, 13.3]);
  const mount = part(body, 'EF-M mounting flange', OPTICAL_AXIS);
  const flange = mesh(mount, '', turned([[24.45,-3.7],[27,-3.7],[28.05,-2.25],
    [28.05,-.62],[27.35,0],[24.45,0],[24.45,-3.7]]), finish.brushed);
  flange.rotation.x = Math.PI / 2;
  mesh(mount, 'Recess lining', disc(24.8, .8, .24), finish.lowlight, [0, 0, -2.9])
    .rotation.x = Math.PI / 2;
  mesh(mount, 'Sensor window', softRect(22.3, 14.8, .38, .44, .1), finish.eyepiece, [0,0,-2.42]);
  const screws = new THREE.InstancedMesh(disc(.66, .24, .08, 12), finish.steel, 4);
  screws.name = 'Mount fasteners';
  screws.userData.explodeWithParent = true;
  const pose = new THREE.Matrix4().makeRotationX(Math.PI / 2);
  for (let n = 0; n < 4; n++) {
    const a = Math.PI / 4 + n * Math.PI / 2;
    screws.setMatrixAt(n, pose.setPosition(26 * Math.cos(a), 26 * Math.sin(a), -.1));
  }
  mount.add(screws);
  mesh(body, 'Lens release catch', softRect(4.3, 8.4, 1.2, 2.8, .48), finish.steel, [41, 0, 13.4]);
  mesh(body, 'Registration mark', disc(1.1, .54, .14, 20), finish.red, [32, 15.5, 13.93])
    .rotation.x = Math.PI / 2;
  mesh(body, 'Focus-assist window', softRect(4, 2.9, .7, .7, .19), finish.eyepiece, [-28.5, 19.5, 13.9]);
}

function addTop(body: THREE.Group, finish: Finishes) {
  mesh(body, 'Bevelled top deck', softRect(119.6, 10, 3.3, 32.7, .95), finish.silver, [0, 23, -2.45]);
  const controls = part(body, 'Deck controls');
  dial(controls, 'Mode dial', -19.3, -6.2, 10.4, 35, finish, true);
  dial(controls, 'Shutter and command dial', -43, 8, 9.1, 32.4, finish);
  mesh(controls, 'Command dial inset', disc(7.35, 2.5, .45), finish.steel, [-43.3, 28.5, -11.1]);
  mesh(controls, 'Flash lid', softRect(18, 1.8, .55, 17, .32), finish.brushed, [44,29.1,-.5]);
  const shoe = part(body, 'Accessory shoe', [3, 28, -2]);
  mesh(shoe, '', softRect(22.2, 1.6, .6, 15.6, .24), finish.steel, [0,.5,0]);
  for (const x of [-9, 9]) mesh(shoe, 'Shoe rail', softRect(2.2, 2.4, .42, 14, .33), finish.brushed, [x,1.9,0])
    .userData.explodeWithParent = true;
  mesh(shoe, 'Shoe stop', softRect(16, 1.1, .3, 2.7, .21), finish.graphite, [0,1.7,5.8]);
  const contacts = new THREE.InstancedMesh(disc(.58, .3, .09, 12), finish.contact, 5);
  contacts.name = 'Electrical contacts';
  contacts.userData.explodeWithParent = true;
  const m = new THREE.Matrix4();
  for (let i = 0; i < 5; i++) contacts.setMatrixAt(i, m.makeTranslation((i % 3 - 1) * 3, 1.5, i < 3 ? -4.7 : -2.3));
  shoe.add(contacts);
}

function addRear(body: THREE.Group, finish: Finishes): THREE.Group {
  mesh(body, 'Thumb pad', softRect(22, 13.2, 2.8, 3.7, .52), finish.rubber, [-44.6, 16, -18.9]);
  const controls = part(body, 'Rear controls and focus switch');
  mesh(controls, 'Focus switch base', softRect(11.1, 6.8, 1.6, 1.65, .39), finish.lowlight, [-42.2, 7.4, -19.0]);
  mesh(controls, 'Focus mode lever', softRect(6.1, 3.4, .84, 2.3, .38), finish.steel, [-42.8, 7.4, -20.11]);
  mesh(controls, 'AF start', disc(2.15, 1.08, .31, 28), finish.graphite, [-42.2, 7.4, -21.32])
    .rotation.x = -Math.PI / 2;
  const rearDial = part(controls, 'Rear control wheel', [-44, -10, -19.7]);
  rearDial.rotation.x = -Math.PI / 2;
  mesh(rearDial, '', turned([[4.25,-1.1],[8.4,-1.1],[9,-.5],[9,.5],[8.6,1.1],[4.25,1.1],[4.25,-1.1]],48), finish.steel);
  flutes(rearDial, 'Control wheel edging', finish.graphite, 34, 8.94, 0, .44, 1.65, .24);
  mesh(rearDial, 'Confirm key', disc(3.78, 1.6, .35), finish.graphite, [0,.59,0]);
  const keys = [['Review key', -39.7, -24], ['Menu key', -51, -24], ['Record key', -53, 1.8]] as const;
  const keyGeometry = softRect(4.8, 3.7, .9, 1.3, .37);
  for (const [name,x,y] of keys) mesh(controls, name, keyGeometry, name === 'Record key' ? finish.red : finish.steel, [x,y,-19.4]);
  for (const x of [-20, 36]) {
    mesh(body, x < 0 ? 'Right hinge barrel' : 'Left hinge barrel', disc(2.36, 8.1, .48, 32),
      finish.steel, [x,21,-21]).rotation.z = Math.PI / 2;
  }
  // One selectable rigid group: the anonymous carrier owns integral named layers during Explode.
  const screen = part(body, 'Tilting LCD', [8,21,-21]);
  mesh(screen, '', softRect(76, 50.02, 1.9, 3.45, .6), finish.graphite, [0,-22.98,-.48]);
  mesh(screen, 'LCD perimeter seal', softRect(69, 46.5, 1.1, .58, .21), finish.lowlight,
    [0,-22.98,-2.265]).userData.explodeWithParent = true;
  const w = 76.2 * 3 / Math.sqrt(13);
  const h = 76.2 * 2 / Math.sqrt(13);
  mesh(screen, 'Active LCD cover glass', softRect(w, h, .22, .32, .04), finish.lcd,
    [0,-23,-2.64]).userData.explodeWithParent = true;
  return screen;
}

export function buildBody(root: THREE.Group, finish: Finishes): THREE.Group {
  const body = part(root, 'Camera body');
  mesh(body, 'Chassis', softRect(119.6, 60, 5.8, 32.55, 1.2), finish.graphite, [0,-2.7,-2.45]);
  mesh(body, 'Base plate', softRect(115, 5.3, 2.2, 35.5, .85), finish.silver, [0,-32.35,-2]);
  mesh(body, 'Tripod socket', turned([[2.1,-.6],[3.2,-.6],[3.2,0],[2.1,0],[2.1,-.6]],32),
    finish.steel, [9,-34.94,2]).rotation.x = Math.PI;
  mesh(body, 'Battery hatch', softRect(28, 12.5, 1.4, .48, .16), finish.graphite,
    [-43,-34.68,4]).rotation.x = Math.PI / 2;
  mesh(body, 'Hatch slide', softRect(7.7, 2.2, .3, .48, .14), finish.steel, [-43,-34.75,7.7])
    .rotation.x = Math.PI / 2;
  const cover = mesh(body, 'Side terminal cover', softRect(13, 26, 2, 2.3, .51), finish.rubber, [58.25,2,-4.3]);
  cover.rotation.y = Math.PI / 2;
  const strapEye = turned([[1.25,-1],[2.65,-1],[3,-.48],[3,.48],[2.65,1],[1.25,1],[1.25,-1]],24);
  for (const x of [-56.6, 56.6]) mesh(body, 'Strap eye', strapEye, finish.steel, [x, 14, 8.7]).rotation.z = Math.PI / 2;
  addFront(body, finish);
  addTop(body, finish);
  return addRear(body, finish);
}

import * as THREE from 'three';
import { OPTICAL_AXIS } from './body';
import { disc, flutes, mesh, part, plate, softRect, turned, type Finishes } from './fabrication';

export function buildZoom(root: THREE.Group, finish: Finishes): void {
  const lens = part(root, 'EF-M 15–45 zoom', OPTICAL_AXIS);
  lens.rotation.x = Math.PI / 2;
  mesh(lens, 'Lens mount collar', turned([[23,0],[26.25,0],[27.4,.8],[27.4,3.15],
    [26.45,4.5],[26.45,7.2],[29,7.2],[29,11.8],[23,11.8],[23,0]]), finish.graphite);
  mesh(lens, 'Rear element', disc(18.5, 1.6, .5), finish.eyepiece, [0,1.2,0]);
  mesh(lens, 'Fixed silver barrel', turned([[27,9.4],[29,9.4],[30.15,10.25],[30.45,10.9],
    [30.45,16.8],[29.72,17.6],[29.72,29.1],[30.38,30],[30.38,31.3],
    [29.45,32.1],[27,32.1],[27,9.4]]), finish.silver);
  const zoom = part(lens, 'Wide zoom ring');
  mesh(zoom, '', turned([[28.7,16.55],[29.65,16.55],[30.17,17.15],[30.17,28.75],
    [29.73,29.35],[28.7,29.35],[28.7,16.55]]), finish.silver);
  flutes(zoom, 'Long zoom flutes', finish.brushed, 124, 30.26, 23, .36, 11.5, .35);
  const latch = mesh(lens, 'Transport lock', softRect(5.2, 4.1, .8, 1.5, .37), finish.steel, [0, 13.3, 30.15]);
  latch.rotation.z = .12;
  const focus = part(lens, 'Narrow focus ring');
  mesh(focus, '', turned([[26.4,31.7],[28.65,31.7],[29.55,32.6],[29.55,36.6],
    [28.9,37.3],[26.4,37.3],[26.4,31.7]]), finish.steel);
  flutes(focus, 'Focus flutes', finish.graphite, 104, 29.56, 34.6, .46, 3.85, .3);
  mesh(lens, 'Stepped inner carrier', turned([[23.4,36.6],[27.75,36.6],[27.75,37.1],[28.85,37.25],
    [28.85,38.9],[28.15,39.38],[28.15,41.1],[27.55,41.65],[25,41.65],[23.4,39.9],[23.4,36.6]]), finish.silver);
  mesh(lens, 'Filter seat', turned([[23.4,39.8],[27.55,39.8],[28,40.12],[28,43.75],[27.4,44.5],
    [24.5,44.5],[24.5,43.1],[24.12,42.8],[24.5,42.45],[24.12,42.12],[24.5,41.8],
    [23.6,41.35],[22.1,40.25],[20.4,40.25],[20.4,39.8],[23.4,39.8]]), finish.steel);
  mesh(lens, 'Inner optical baffle', turned([[17.4,36.9],[22.5,36.9],[22.5,39.8],[21.5,40.35],
    [20.7,39.85],[19.5,39.85],[18.4,38.5],[17.4,38.5],[17.4,36.9]]), finish.lowlight);
  mesh(lens, 'Recessed coated front element', turned([[0,35.85],[17.45,35.85],[18.75,36.4],
    [18.85,38.15],[16.0,39.1],[12,39.83],[7.9,40.2],[3.9,40.38],[0,40.43]],72), finish.optical);
  const lugShape = new THREE.Shape();
  lugShape.absarc(0, 0, 28.42, -.20, .20, false);
  lugShape.lineTo(27.26 * Math.cos(.20), 27.26 * Math.sin(.20));
  lugShape.absarc(0, 0, 27.26, .20, -.20, true);
  lugShape.closePath();
  const lug = plate(lugShape, 1.65, .13).rotateX(-Math.PI / 2);
  for (let n = 0; n < 3; n++) {
    mesh(lens, `Hood lug ${n + 1}`, lug, finish.graphite, [0,42.05,0]).rotation.y = .62 + n * Math.PI * 2 / 3;
  }
}

export function buildFinder(root: THREE.Group, finish: Finishes): void {
  const finder = part(root, 'EVF-DC2 finder', [3, 29.8, -1]);
  mesh(finder, 'Finder shoe foot', softRect(17.9, 2.1, 1, 14.1, .39), finish.steel, [0,.7,-1]);
  mesh(finder, 'Finder base', softRect(22, 5.1, 2, 20.7, .65), finish.graphite, [0,3.6,-1]);
  const caseShape = new THREE.Shape();
  caseShape.moveTo(-14,6.3).quadraticCurveTo(-15,8.2,-15.1,12.5)
    .quadraticCurveTo(-15,19.4,-12.4,21.7).quadraticCurveTo(-9,25.45,-4.9,25.45)
    .lineTo(5.0,25.45).quadraticCurveTo(10.3,25.4,13.1,21.1)
    .quadraticCurveTo(15.3,18.4,15.5,13).quadraticCurveTo(15,7.7,13.6,6.3).closePath();
  mesh(finder, 'Curved silver finder case', plate(caseShape, 31.7, .75), finish.silver, [0,0,.4]);
  mesh(finder, 'Finder front insert', softRect(24.3, 10.2, 2.8, 1.38, .49), finish.graphite, [0,12.86,16.03]);
  mesh(finder, 'Finder adjustment wheel', disc(3.8, 2.5, .42,32), finish.steel, [-13.5,10.4,-7.9])
    .rotation.z = Math.PI / 2;
  const seal = new THREE.Shape();
  seal.moveTo(-11.1,-6.85).quadraticCurveTo(-15.8,-6.6,-15.8,-3.1).lineTo(-15.8,2.9)
    .quadraticCurveTo(-15.8,6.7,-11.7,6.9).quadraticCurveTo(0,8.4,11.7,6.9)
    .quadraticCurveTo(15.8,6.7,15.8,2.9).lineTo(15.8,-3.1)
    .quadraticCurveTo(15.8,-6.6,11.1,-6.85).quadraticCurveTo(0,-8.25,-11.1,-6.85).closePath();
  const aperture = new THREE.Path();
  aperture.moveTo(-8.0,-4.35).lineTo(8.0,-4.35).quadraticCurveTo(9.4,-4.35,9.4,-2.95)
    .lineTo(9.4,2.95).quadraticCurveTo(9.4,4.35,8.0,4.35).lineTo(-8.0,4.35)
    .quadraticCurveTo(-9.4,4.35,-9.4,2.95).lineTo(-9.4,-2.95)
    .quadraticCurveTo(-9.4,-4.35,-8.0,-4.35).closePath();
  seal.holes.push(aperture);
  const ocular = part(finder, 'Finder eyecup', [0,13.5,-19.85]);
  mesh(ocular, '', plate(seal, 9.9, .65), finish.rubber);
  mesh(ocular, 'Recessed eyepiece glass', softRect(17.4, 7.8, 1.05, .94, .24), finish.eyepiece, [0,0,-1.8])
    .userData.explodeWithParent = true;
}

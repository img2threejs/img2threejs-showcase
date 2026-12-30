// The model is laid out in the reference picture's pixels: 100 px = 1 unit, shaft axis at x = 0.
import * as THREE from 'three';
export const X = px => (px - 836) / 100, Y = py => (470 - py) / 100;
export const P = (px, py, z = 0) => new THREE.Vector3(X(px), Y(py), z);
export const A = (px, py, z = 0) => [X(px), Y(py), z];

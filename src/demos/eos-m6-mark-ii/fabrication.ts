import * as THREE from 'three';

type Section = readonly [radius: number, height: number];
type Position = readonly [x: number, y: number, z: number];

export function part(parent: THREE.Group, name: string, at: Position = [0, 0, 0]): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  group.position.set(...at);
  parent.add(group);
  return group;
}

export function mesh(parent: THREE.Group, name: string, geo: THREE.BufferGeometry,
  material: THREE.Material, at: Position = [0, 0, 0]): THREE.Mesh {
  const object = new THREE.Mesh(geo, material);
  object.name = name;
  object.position.set(...at);
  parent.add(object);
  return object;
}

export function plate(shape: THREE.Shape, depth: number, bevel: number): THREE.ExtrudeGeometry {
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: depth - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel,
    bevelSegments: 2, curveSegments: 8,
  });
  return geometry.translate(0, 0, -(depth - 2 * bevel) / 2);
}

export function softRect(w: number, h: number, r: number, depth: number, bevel: number): THREE.ExtrudeGeometry {
  const x = w / 2 - bevel;
  const y = h / 2 - bevel;
  const s = new THREE.Shape();
  s.moveTo(-x + r, -y);
  s.lineTo(x - r, -y).quadraticCurveTo(x, -y, x, -y + r);
  s.lineTo(x, y - r).quadraticCurveTo(x, y, x - r, y);
  s.lineTo(-x + r, y).quadraticCurveTo(-x, y, -x, y - r);
  s.lineTo(-x, -y + r).quadraticCurveTo(-x, -y, -x + r, -y);
  return plate(s, depth, bevel);
}

export function turned(section: readonly Section[], segments = 64): THREE.LatheGeometry {
  return new THREE.LatheGeometry(section.map(([r, y]) => new THREE.Vector2(r, y)), segments);
}

export function disc(radius: number, thickness: number, rim: number, segments = 40): THREE.LatheGeometry {
  return turned([[0, -thickness / 2], [radius - rim, -thickness / 2],
    [radius, -thickness / 2 + rim], [radius, thickness / 2 - rim],
    [radius - rim, thickness / 2], [0, thickness / 2]], segments);
}

// One editable InstancedMesh per knurl/tick band, aligned radially around the outgoing +Y axis.
export function flutes(parent: THREE.Group, name: string, material: THREE.Material,
  count: number, radius: number, y: number, width: number, length: number, depth: number): void {
  const detail = new THREE.InstancedMesh(new THREE.BoxGeometry(width, length, depth), material, count);
  detail.name = name;
  detail.userData.explodeWithParent = true;
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    const angle = 2 * Math.PI * i / count;
    matrix.makeRotationY(angle).setPosition(radius * Math.sin(angle), y, radius * Math.cos(angle));
    detail.setMatrixAt(i, matrix);
  }
  parent.add(detail);
}

export interface Finishes {
  silver: THREE.MeshStandardMaterial;
  brushed: THREE.MeshStandardMaterial;
  graphite: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  lowlight: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  ink: THREE.MeshStandardMaterial;
  red: THREE.MeshStandardMaterial;
  contact: THREE.MeshStandardMaterial;
  lcd: THREE.MeshPhysicalMaterial;
  optical: THREE.MeshPhysicalMaterial;
  eyepiece: THREE.MeshPhysicalMaterial;
}

export function materials(): Finishes {
  const finish = (name: string, color: number, metalness: number, roughness: number) =>
    new THREE.MeshStandardMaterial({ name, color, metalness, roughness });
  return {
    silver: finish('Satin silver alloy', 0xc2c5c8, .66, .32),
    brushed: finish('Fine silver rim', 0xced0d1, .78, .24),
    graphite: finish('Matte graphite shell', 0x25282b, .12, .68),
    rubber: finish('Dry black elastomer', 0x1e2225, .02, .9),
    lowlight: finish('Black lining and gasket', 0x0b0e11, .03, .71),
    steel: finish('Dark control alloy', 0x32363c, .55, .38),
    ink: finish('Neutral index inlay', 0xc9c9c2, .04, .73),
    red: finish('Shutter and registration accent', 0xb44937, .08, .49),
    contact: finish('Shoe contact metal', 0xb69a63, .74, .35),
    lcd: new THREE.MeshPhysicalMaterial({ name: 'Smoke LCD cover', color: 0x161e2c,
      metalness: .18, roughness: .22, clearcoat: .65, clearcoatRoughness: .24 }),
    optical: new THREE.MeshPhysicalMaterial({ name: 'Coated front element', color: 0x151e27,
      metalness: .24, roughness: .14, clearcoat: 1, clearcoatRoughness: .08,
      iridescence: .24, iridescenceIOR: 1.42, iridescenceThicknessRange: [190, 320] }),
    eyepiece: new THREE.MeshPhysicalMaterial({ name: 'Coated ocular', color: 0x22243a,
      metalness: .28, roughness: .21, clearcoat: .85, clearcoatRoughness: .12 }),
  };
}

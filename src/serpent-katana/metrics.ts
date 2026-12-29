import type * as THREE from 'three';

export interface PartCount {
  name: string;
  meshes: number;
  triangles: number;
}

export interface ModelCounts {
  triangles: number;
  meshes: number;
  materials: number;
  imageTextures: number;
  parts: PartCount[];
}

/** How many times a mesh's geometry is built: once, or once per instance. */
function copies(mesh: THREE.Mesh): number {
  const instanced = mesh as THREE.InstancedMesh;
  if (instanced.isInstancedMesh) return instanced.count;
  const geometry = mesh.geometry as THREE.InstancedBufferGeometry;
  if (!geometry.isInstancedBufferGeometry) return 1;
  // The serpent's iA stores every authored instance; its draw count changes with the pose.
  return geometry.attributes.iA?.count ?? geometry.instanceCount;
}

/** Textures that hold a picture. Tables computed by the code and render targets are not image textures. */
function images(material: THREE.Material): THREE.Texture[] {
  return Object.values(material).filter((value): value is THREE.Texture =>
    !!value?.isTexture && !value.isDataTexture && !value.isRenderTargetTexture);
}

/**
 * What the model is built of, counted from the objects themselves: hidden meshes and every instance
 * included, whatever a frame happens to draw. A listed part inside another one is counted only as itself.
 */
export function countModel(parts: [name: string, ...roots: THREE.Object3D[]][]): ModelCounts {
  const listed = new Set(parts.flatMap(([, ...roots]) => roots));
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  const rows = parts.map(([name, ...roots]) => {
    const row = { name, meshes: 0, triangles: 0 };
    const walk = (object: THREE.Object3D) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh) {
        const { index, attributes } = mesh.geometry;
        const triangles = mesh.userData.authoredTriangles ?? (index?.count ?? attributes.position.count) / 3;
        row.meshes++;
        row.triangles += triangles * copies(mesh);
        for (const material of [mesh.material].flat()) {
          materials.add(material);
          for (const texture of images(material)) textures.add(texture);
        }
      }
      for (const child of object.children) if (!listed.has(child)) walk(child);
    };
    roots.forEach(walk);
    return row;
  });
  const sum = (key: 'meshes' | 'triangles') => rows.reduce((total, row) => total + row[key], 0);
  return { triangles: sum('triangles'), meshes: sum('meshes'), materials: materials.size, imageTextures: textures.size, parts: rows };
}

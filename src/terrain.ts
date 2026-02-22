import * as THREE from 'three';

// Terrain dimensions (large, extends well beyond the course)
export const TERRAIN_WIDTH = 600;
export const TERRAIN_DEPTH = 1400;
const SEGMENTS_X = 120;
const SEGMENTS_Z = 280;

// The course itself is a 600-unit run centered in the terrain
export const COURSE_LENGTH = 600;
const SLOPE_HEIGHT = 160;

// Playable area — drone crashes if it leaves this
export const BOUNDS = {
  minX: -130,
  maxX: 130,
  minZ: -370,
  maxZ: 370,
};

function pseudoNoise(x: number, z: number): number {
  const s = Math.sin(x * 0.05 + z * 0.03) * 0.5
    + Math.sin(x * 0.12 - z * 0.07) * 0.3
    + Math.sin(x * 0.03 + z * 0.11) * 0.2;
  return s;
}

// Heightmap function — continuous across the full terrain
function heightAt(x: number, z: number): number {
  const courseHalf = COURSE_LENGTH / 2;

  // Base slope depends on z position
  let baseY: number;
  if (z < -courseHalf) {
    // Above start: mountain rises steeply upward
    const extra = (-courseHalf - z) / 400; // 0..~1
    baseY = SLOPE_HEIGHT + extra * 40 + extra * extra * 50;
  } else if (z > courseHalf) {
    // Below finish: gradual flatten into valley
    const extra = (z - courseHalf) / 400;
    baseY = Math.max(-5, -extra * 12);
  } else {
    // Course section: linear slope
    const t = (z + courseHalf) / COURSE_LENGTH;
    baseY = SLOPE_HEIGHT * (1 - t);
  }

  // Side ridges — mountain walls flanking the course
  const absX = Math.abs(x);
  if (absX > 40) {
    const ridgeT = (absX - 40) / 120;
    baseY += ridgeT * ridgeT * 60;
  }

  // Gentle valley bowl in the course corridor
  const centerDist = absX / (TERRAIN_WIDTH / 2);
  baseY += centerDist * centerDist * 6;

  // Terrain noise
  baseY += pseudoNoise(x, z) * 4;

  return baseY;
}

export function createTerrain(): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(
    TERRAIN_WIDTH, TERRAIN_DEPTH,
    SEGMENTS_X, SEGMENTS_Z,
  );
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors: number[] = [];

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);

    const y = heightAt(x, z);
    pos.setY(i, y);

    // Vertex coloring — snow everywhere, with subtle variation
    const centerDist = Math.abs(x) / (TERRAIN_WIDTH / 2);

    // Higher elevation → slightly blue-grey (rock peeking through)
    const rockFactor = Math.max(0, Math.min(1, (y - 170) / 50));

    // Base snow color: bright white with subtle blue tint in shadows
    let r = 0.91 - centerDist * centerDist * 0.08;
    let g = 0.93 - centerDist * centerDist * 0.06;
    let b = 0.96 - centerDist * centerDist * 0.03;

    // Rock at high elevation (grey)
    r -= rockFactor * 0.18;
    g -= rockFactor * 0.18;
    b -= rockFactor * 0.14;

    colors.push(
      Math.max(0, Math.min(1, r)),
      Math.max(0, Math.min(1, g)),
      Math.max(0, Math.min(1, b)),
    );
  }

  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    flatShading: true,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

export interface TreeField {
  group: THREE.Group;
  positions: THREE.Vector3[];
}

export function createTrees(terrain: THREE.Mesh): TreeField {
  const group = new THREE.Group();
  const positions: THREE.Vector3[] = [];

  const trunkGeo = new THREE.CylinderGeometry(0.3, 0.4, 3, 5);
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x5c3a1e });
  const leafGeo = new THREE.ConeGeometry(2.5, 5, 6);
  const leafMat = new THREE.MeshLambertMaterial({ color: 0x2d5a27 });

  const raycaster = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const origin = new THREE.Vector3();

  // More trees spread across the larger terrain
  for (let i = 0; i < 600; i++) {
    // Distribute across the terrain, but avoid the course center corridor
    let x: number;
    const z = (Math.random() - 0.5) * TERRAIN_DEPTH * 0.85;

    if (Math.random() < 0.6) {
      // Trees along course edges (close, but not in the corridor)
      const side = Math.random() > 0.5 ? 1 : -1;
      x = side * (30 + Math.random() * 50);
    } else {
      // Trees further out in the mountain landscape
      const side = Math.random() > 0.5 ? 1 : -1;
      x = side * (60 + Math.random() * 160);
    }

    origin.set(x, 500, z);
    raycaster.set(origin, down);
    const hits = raycaster.intersectObject(terrain);
    if (hits.length === 0) continue;

    const y = hits[0].point.y;

    // Skip trees at very high elevation (above treeline)
    if (y > 160) continue;

    const scale = 0.7 + Math.random() * 0.8;

    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.position.set(x, y + 1.5 * scale, z);
    trunk.scale.setScalar(scale);

    const leaves = new THREE.Mesh(leafGeo, leafMat);
    leaves.position.set(x, y + 4.5 * scale, z);
    leaves.scale.setScalar(scale);

    group.add(trunk, leaves);
    positions.push(new THREE.Vector3(x, y, z));
  }

  return { group, positions };
}

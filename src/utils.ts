import * as THREE from 'three';

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function lerpV3(out: THREE.Vector3, target: THREE.Vector3, t: number): void {
  out.x = lerp(out.x, target.x, t);
  out.y = lerp(out.y, target.y, t);
  out.z = lerp(out.z, target.z, t);
}

// Get height of terrain at (x, z) by raycasting down
const _raycaster = new THREE.Raycaster();
const _down = new THREE.Vector3(0, -1, 0);
const _origin = new THREE.Vector3();

export function getTerrainHeight(
  terrain: THREE.Mesh,
  x: number,
  z: number,
): number {
  _origin.set(x, 500, z);
  _raycaster.set(_origin, _down);
  const hits = _raycaster.intersectObject(terrain);
  if (hits.length > 0) {
    return hits[0].point.y;
  }
  return 0;
}

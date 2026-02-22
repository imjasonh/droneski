import * as THREE from 'three';
import { clamp } from './utils';

export interface ScoreState {
  total: number;
  frameCount: number;
  centeringSum: number;
  visibilitySum: number;
  distanceSum: number;
  smoothnessSum: number;
}

export function createScoreState(): ScoreState {
  return {
    total: 0,
    frameCount: 0,
    centeringSum: 0,
    visibilitySum: 0,
    distanceSum: 0,
    smoothnessSum: 0,
  };
}

export interface FrameScore {
  centering: number;   // 0-1, how centered the skier is in frame
  visibility: number;  // 0 or 1, is skier on screen at all
  distance: number;    // 0-1, ideal distance scoring
  smoothness: number;  // 0-1, camera smoothness
  frameTotal: number;  // weighted sum for this frame
}

const IDEAL_DISTANCE = 30; // ideal distance from skier
const MAX_DISTANCE = 80;   // beyond this, score = 0

export function scoreFrame(
  camera: THREE.PerspectiveCamera,
  skierWorldPos: THREE.Vector3,
  droneWorldPos: THREE.Vector3,
  angularJerk: number,
): FrameScore {
  // Project skier position to screen space
  const screenPos = skierWorldPos.clone().project(camera);

  // Visibility: is skier in front of camera and on screen?
  const inFront = screenPos.z < 1 && screenPos.z > 0;
  const onScreen = Math.abs(screenPos.x) < 1 && Math.abs(screenPos.y) < 1;
  const visibility = (inFront && onScreen) ? 1 : 0;

  // Centering: distance from screen center (0,0) in NDC
  // screenPos.x and screenPos.y are in [-1, 1]
  const centerDist = Math.sqrt(screenPos.x * screenPos.x + screenPos.y * screenPos.y);
  const centering = visibility * clamp(1 - centerDist / 1.2, 0, 1);

  // Distance scoring: bell curve around ideal distance
  const dist = droneWorldPos.distanceTo(skierWorldPos);
  const distNorm = Math.abs(dist - IDEAL_DISTANCE) / MAX_DISTANCE;
  const distance = clamp(1 - distNorm * 2, 0, 1);

  // Smoothness: penalize jerky camera
  const jerkPenalty = clamp(angularJerk * 50, 0, 1);
  const smoothness = 1 - jerkPenalty;

  // Weighted total
  const frameTotal =
    centering * 0.35 +
    visibility * 0.25 +
    distance * 0.20 +
    smoothness * 0.20;

  return { centering, visibility, distance, smoothness, frameTotal };
}

export function updateScoreState(state: ScoreState, frame: FrameScore): void {
  state.frameCount++;
  state.centeringSum += frame.centering;
  state.visibilitySum += frame.visibility;
  state.distanceSum += frame.distance;
  state.smoothnessSum += frame.smoothness;
  state.total += frame.frameTotal * 10; // scale up for display
}

export function getRatingColor(frameTotal: number): string {
  if (frameTotal > 0.85) return '#ffdd00';
  if (frameTotal > 0.7) return '#44ff44';
  if (frameTotal > 0.5) return '#88ccff';
  if (frameTotal > 0.3) return '#ffaa44';
  return '#ff4444';
}


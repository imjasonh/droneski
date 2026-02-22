import * as THREE from 'three';
import { clamp, getTerrainHeight } from './utils';
import type { AudioState } from './audio';

// Physics
const GRAVITY = 18;
const MAX_THRUST = 34;          // full throttle (W held)
const IDLE_THRUST_RATIO = 1.0;  // fully counteracts gravity when coasting — stable hover
const LINEAR_DRAG = 1.0;
const THRUST_TILT = 30 * Math.PI / 180; // motors tilted 30° forward from vertical

// Rotation
const MOUSE_SENSITIVITY = 0.006; // mouse pixels → angular velocity impulse (rad/s)
const MOUSE_RESPONSE = 10;       // how fast pending mouse input drains into angular velocity (per second)
const ROLL_TORQUE = 6;           // A/D roll acceleration (rad/s²)
const ANGULAR_DRAG = 4.5;        // rotational damping
const ROLL_RETURN = 3;           // roll self-leveling strength

// Collision
const CRASH_ALTITUDE = 1.0;
const TREE_COLLISION_RADIUS = 2.5;

export class Drone {
  camera: THREE.PerspectiveCamera;
  crashed = false;
  crashReason = '';

  private terrain: THREE.Mesh;
  private velocity = new THREE.Vector3();

  // Orientation as euler angles
  private pitch = 0;
  private yaw = 0;
  private roll = 0;

  // Angular velocity (rad/s)
  private angVelPitch = 0;
  private angVelYaw = 0;
  private angVelRoll = 0;

  // Mouse accumulator (pixels per frame)
  private mouseAccumX = 0;
  private mouseAccumY = 0;

  // Pending angular velocity from mouse input, drains over time
  private pendingYaw = 0;
  private pendingPitch = 0;

  // Input state
  private keys: Record<string, boolean> = {};
  private pointerLocked = false;

  // Smoothness tracking for scoring
  private prevPitch = 0;
  private prevYaw = 0;
  angularJerk = 0;

  constructor(camera: THREE.PerspectiveCamera, terrain: THREE.Mesh) {
    this.camera = camera;
    this.terrain = terrain;
    this.setupInput();
  }

  private setupInput(): void {
    document.addEventListener('keydown', (e) => {
      this.keys[e.code] = true;
    });
    document.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.pointerLocked) return;
      this.mouseAccumX += e.movementX;
      this.mouseAccumY += e.movementY;
    });
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement !== null;
    });
  }

  lockPointer(): void {
    document.body.requestPointerLock();
  }

  setPosition(pos: THREE.Vector3): void {
    this.camera.position.copy(pos);
    this.velocity.set(0, 0, 0);
  }

  setLookDirection(yaw: number, pitch: number): void {
    this.yaw = yaw;
    this.pitch = pitch;
    this.roll = 0;
    this.angVelPitch = 0;
    this.angVelYaw = 0;
    this.angVelRoll = 0;
  }

  reset(): void {
    this.crashed = false;
    this.crashReason = '';
    this.velocity.set(0, 0, 0);
    this.roll = 0;
    this.angVelPitch = 0;
    this.angVelYaw = 0;
    this.angVelRoll = 0;
    this.mouseAccumX = 0;
    this.mouseAccumY = 0;
    this.pendingYaw = 0;
    this.pendingPitch = 0;
  }

  triggerCrash(reason: string): void {
    if (this.crashed) return;
    this.crashed = true;
    this.crashReason = reason;
  }

  update(dt: number, treePositions: THREE.Vector3[]): void {
    if (this.crashed) return;

    // --- Angular updates ---

    // Mouse → pending angular velocity pool (simulates rotational inertia)
    this.pendingYaw += this.mouseAccumX * MOUSE_SENSITIVITY;
    this.pendingPitch += this.mouseAccumY * MOUSE_SENSITIVITY;
    this.mouseAccumX = 0;
    this.mouseAccumY = 0;

    // Drain pending input into actual angular velocity
    const blend = 1 - Math.exp(-MOUSE_RESPONSE * dt);
    this.angVelYaw -= this.pendingYaw * blend;
    this.angVelPitch -= this.pendingPitch * blend;
    this.pendingYaw *= (1 - blend);
    this.pendingPitch *= (1 - blend);

    // A/D → roll torque
    if (this.keys['KeyA']) this.angVelRoll += ROLL_TORQUE * dt;
    if (this.keys['KeyD']) this.angVelRoll -= ROLL_TORQUE * dt;

    // Roll self-leveling (spring force back to zero)
    this.angVelRoll -= this.roll * ROLL_RETURN * dt;

    // Angular drag
    const angDrag = Math.max(0, 1 - ANGULAR_DRAG * dt);
    this.angVelPitch *= angDrag;
    this.angVelYaw *= angDrag;
    this.angVelRoll *= angDrag;

    // Integrate orientation
    this.pitch += this.angVelPitch * dt;
    this.yaw += this.angVelYaw * dt;
    this.roll += this.angVelRoll * dt;

    // Clamp pitch
    this.pitch = clamp(this.pitch, -Math.PI / 2 + 0.1, Math.PI / 2 - 0.1);

    // Build camera orientation
    const euler = new THREE.Euler(this.pitch, this.yaw, this.roll, 'YXZ');
    this.camera.quaternion.setFromEuler(euler);

    // --- Linear updates ---

    if (this.keys['KeyW']) {
      // Thrust along a forward-tilted local vector (simulates tilted motors)
      const thrustDir = new THREE.Vector3(
        0,
        Math.cos(THRUST_TILT),
        -Math.sin(THRUST_TILT),
      ).applyQuaternion(this.camera.quaternion);
      this.velocity.x += thrustDir.x * MAX_THRUST * dt;
      this.velocity.y += thrustDir.y * MAX_THRUST * dt;
      this.velocity.z += thrustDir.z * MAX_THRUST * dt;
    } else if (!this.keys['KeyS']) {
      // Idle hover assist — world-up only, flight controller keeping altitude
      this.velocity.y += GRAVITY * IDLE_THRUST_RATIO * dt;
    }
    // S = cut engines, no thrust at all

    // Gravity (always world down)
    this.velocity.y -= GRAVITY * dt;

    // Air drag
    const dragFactor = Math.max(0, 1 - LINEAR_DRAG * dt);
    this.velocity.multiplyScalar(dragFactor);

    // Integrate position
    this.camera.position.x += this.velocity.x * dt;
    this.camera.position.y += this.velocity.y * dt;
    this.camera.position.z += this.velocity.z * dt;

    // --- Collision checks ---

    const terrainH = getTerrainHeight(
      this.terrain,
      this.camera.position.x,
      this.camera.position.z,
    );
    if (this.camera.position.y < terrainH + CRASH_ALTITUDE) {
      this.crashed = true;
      this.crashReason = 'TERRAIN';
      this.camera.position.y = terrainH + CRASH_ALTITUDE;
      return;
    }

    const pos = this.camera.position;
    for (const treePos of treePositions) {
      const dx = pos.x - treePos.x;
      const dz = pos.z - treePos.z;
      const horizDist = Math.sqrt(dx * dx + dz * dz);
      const dy = pos.y - treePos.y;
      if (horizDist < TREE_COLLISION_RADIUS && dy > -1 && dy < 8) {
        this.crashed = true;
        this.crashReason = 'TREE';
        return;
      }
    }

    // --- Scoring ---

    const angularDelta = Math.sqrt(
      (this.pitch - this.prevPitch) ** 2 +
      (this.yaw - this.prevYaw) ** 2,
    );
    this.angularJerk = angularDelta;
    this.prevPitch = this.pitch;
    this.prevYaw = this.yaw;
  }

  getPosition(): THREE.Vector3 {
    return this.camera.position.clone();
  }

  getAudioState(): AudioState {
    const throttle = this.keys['KeyW'] ? 'full' : this.keys['KeyS'] ? 'cut' : 'idle';
    const speed = this.velocity.length();
    return { throttle, speed, rollAngVel: this.angVelRoll };
  }

  getAltitudeAboveTerrain(): number {
    const terrainH = getTerrainHeight(
      this.terrain,
      this.camera.position.x,
      this.camera.position.z,
    );
    return this.camera.position.y - terrainH;
  }
}

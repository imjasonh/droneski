# Droneski

A browser game where you pilot a camera drone filming a skier racing downhill. Built with Three.js + TypeScript + Vite.

## Quick reference

```
npm run dev     # start dev server
npm run build   # typecheck + production build
npx tsc --noEmit  # typecheck only
```

## Game concept

You control a drone (WASD + mouse) trying to keep a skier centered in your viewfinder as they race a procedurally-generated slalom course. The reticle border color shifts green/yellow/red based on shot quality (centering, visibility, distance, smoothness). Each run generates a new random course. The game ends when the skier finishes or the drone crashes.

## Architecture

All source is in `src/`. Single-page app, HTML/CSS in `index.html`.

| File | Responsibility |
|------|---------------|
| `main.ts` | Game loop, state machine (`start`/`countdown`/`playing`/`ended`), orchestration |
| `terrain.ts` | Heightmap generation, terrain mesh, trees. `SLOPE_HEIGHT=160`, `COURSE_LENGTH=600` |
| `course.ts` | Procedural course path (CatmullRomCurve3), gates, start/finish arches. Rejects courses below minimum bendiness |
| `skier.ts` | Autonomous skier: curvature-based racing line, physics-based speed (slope + turn braking), lean |
| `drone.ts` | Player-controlled drone: input handling, pointer lock, collision detection |
| `scoring.ts` | Per-frame scoring (centering/visibility/distance/smoothness), rating color thresholds |
| `hud.ts` | HUD updates (stats, warnings, reticle color), end screen |
| `minimap.ts` | Corner minimap showing course, skier, drone positions |
| `audio.ts` | Drone motor audio (Web Audio API) |
| `utils.ts` | `getTerrainHeight()` (raycast), `clamp()` |

## Key systems

### Terrain
- 600x1400 unit plane, 120-segment heightmap with pseudo-noise
- Linear slope from `SLOPE_HEIGHT` (160) to 0 over `COURSE_LENGTH` (600 units)
- Side ridges, center valley bowl, vertex-colored snow/rock

### Course generation (`course.ts`)
- 25 control points with momentum-based lateral wandering, clamped to ±25 units
- Start/end pinned at center. Catmull-Rom spline, tension 0.5
- **Bendiness check**: total absolute lateral displacement must exceed `MIN_BENDINESS` (80); regenerates until met
- Snapped to terrain height after generation

### Skier (`skier.ts`)
The skier follows a **curvature-based racing line**, not a random walk:
1. Signed curvature computed at 201 samples via XZ cross product of neighboring tangents
2. Weighted lookahead (20 samples) converts curvature to lateral offset (positions inside turns)
3. Per-turn random error (±1.5) so each run looks different; resets on straights
4. Clamped ±4m, edge-faded, 4-pass box-filter smoothed
5. Sampled via linear interpolation

**Speed physics**:
- `baseSpeed = 0.036` (t-space units/s, ~28s run)
- Slope factor: `1 + (-dy) * 0.5`, clamped 0.5-1.6. Steeper = faster
- Turn penalty: `min(|curvature| * 300, 0.30)` speed reduction
- Warmup: first 1.5s eases from 30% to full speed

**Lean physics**:
- `atan2(centripetal_accel, gravity)` — physically correct balance angle
- Centripetal accel = worldSpeed * angularVelocity (from heading change)
- Exponentially smoothed, max ±0.7 rad (~40 degrees)
- Applied as roll rotation on forward axis after `lookAt`

### Scoring
- Per-frame: centering (35%), visibility (25%), distance (20%), smoothness (20%)
- Ideal distance from skier: 30m. Smoothness penalizes angular jerk
- Reticle border color reflects current score (green > yellow > orange > red)
- End screen shows stat breakdown percentages, no letter grade

### Pointer lock
- Acquired on game start click. Re-acquired on click during `playing`/`countdown` if lost (handles alt-tab)
- Released on game end (`document.exitPointerLock()`)

## Conventions

- Units are roughly 1:1 meters. Course is ~600m long with ~160m elevation drop
- Progress `t` is 0..1 along the CatmullRomCurve3 (arc-length parameterized via `getPointAt`)
- `dt` is seconds, capped at 0.05 in the game loop
- Terrain height lookup uses raycasting downward from y=500
- Course objects are grouped under `courseGroup` and fully disposed/rebuilt each run

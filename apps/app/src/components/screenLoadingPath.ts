/**
 * The scoop, sampled into keyframes of one 0..1 Animated.Value (so it all runs on the native driver).
 *
 * The fork's TIP follows a parabola: in from the upper left, down to a lowest point inside the heap at about t=0.45,
 * up and out to the upper right. The fork's axis (handle to tip, degrees below horizontal) is about 40 on entry,
 * steepens to 70 at the dip so the tines go straight down into the food, then swings to -35 (tip up-right) as it
 * scoops out. x is measured from the bowl's centre, y from the top of the loader, in dp.
 */
export const SURFACE_Y = 52; // top of the food heap
export const HEAP_HALF_WIDTH = 24;
export const FORK_HALF_LENGTH = 24;

const HALF_SPAN = 40;
const DIP_Y = SURFACE_Y + 15; // the tip's lowest point: clearly buried, hidden by the heap's front edge
const DEPTH = 44;
const STEPS = 10; // 11 sampled poses, the dip at the middle one
const ENTRY_DEG = 40;
const DIP_DEG = 70;
const EXIT_DEG = -35;

const rad = (d: number) => (d * Math.PI) / 180;
/** Axis angle below horizontal at u in [-1, 1] along the path: steepening into the dip, then easing out to the exit. */
const axisDeg = (u: number) => (u <= 0 ? ENTRY_DEG + (DIP_DEG - ENTRY_DEG) * (u + 1) : EXIT_DEG + (DIP_DEG - EXIT_DEG) * (0.5 + 0.5 * Math.cos(Math.PI * u)));

const poses = Array.from({ length: STEPS + 1 }, (_, n) => {
  const u = (n - STEPS / 2) / (STEPS / 2);
  const phi = axisDeg(u);
  const tipX = u * HALF_SPAN;
  const tipY = DIP_Y - DEPTH * u * u;
  // The fork rotates about its centre: tilt 0 points the tines straight down, and the tip is the centre plus half a fork along the axis.
  return { x: tipX - FORK_HALF_LENGTH * Math.cos(rad(phi)), y: tipY - FORK_HALF_LENGTH * Math.sin(rad(phi)), tilt: phi - 90, key: 0.05 + (n * 0.85) / STEPS };
});
const LOWEST = STEPS / 2;
const first = poses[0];
const last = poses[STEPS];

// Keys: 0 (waiting off-screen), the 11 poses, 0.95 (faded out at the exit), 1 (back at the start, still faded out).
export const KEYS = [0, ...poses.map((p) => p.key), 0.95, 1];
export const FORK_X = [first.x, ...poses.map((p) => p.x), last.x, first.x];
export const FORK_Y = [first.y, ...poses.map((p) => p.y), last.y, first.y];
export const FORK_TILT_DEG = [first.tilt, ...poses.map((p) => p.tilt), last.tilt, first.tilt];
export const FORK_OPACITY = [0, ...poses.map(() => 1), 0, 0];
/** The scooped bite fades in as the fork lifts out of the heap, then stays on the tip until the fork has gone. */
export const BITE_OPACITY = [0, ...poses.map((_, n) => (n <= LOWEST ? 0 : n === LOWEST + 1 ? 0.5 : 1)), 1, 0];
/** The heap thins as the bite leaves and eases back to full over the end of the loop, after the fork has left. */
export const HEAP_SCALE = [1, ...poses.map((_, n) => (n <= LOWEST ? 1 : n === LOWEST + 1 ? 0.9 : 0.8)), 0.9, 1];
/** The still frame for Reduce Motion: a few poses after the dip, bite on the tines. */
export const STILL_INDEX = LOWEST + 3;

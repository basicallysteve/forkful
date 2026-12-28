/**
 * The scoop, sampled into keyframes of one 0..1 Animated.Value (so it all runs on the native driver).
 *
 * The fork's centre follows a parabola: in from the upper left, down to a lowest point over the bowl, up and out to
 * the upper right. The fork's tilt follows the path's tangent (tines lead), clamped so it never flips over. x is
 * measured from the bowl's centre, y from the top of the loader, in dp.
 */
export const SURFACE_Y = 52; // top of the food heap
export const HEAP_HALF_WIDTH = 24;
export const FORK_HALF_LENGTH = 24;

const VERTEX_X = -16; // the lowest point is left of centre because the tines point right when the fork is level
const HALF_SPAN = 40;
const BOTTOM_Y = 60; // the fork's centre at the lowest point: the tines are 8 dp below the food's surface
const DEPTH = 36;
const STEPS = 10; // 11 sampled poses
const MAX_TILT_DEG = -115;

const deg = (rad: number) => (rad * 180) / Math.PI;
const pathX = (n: number) => VERTEX_X - HALF_SPAN + (n * 2 * HALF_SPAN) / STEPS;
const pathY = (x: number) => BOTTOM_Y - DEPTH * ((x - VERTEX_X) / HALF_SPAN) ** 2;
/** Tines lead: tilt 0 points them straight down, negative tips them toward the right. */
const tilt = (x: number) => Math.max(deg(Math.atan2(-1, (-2 * DEPTH * (x - VERTEX_X)) / HALF_SPAN ** 2)), MAX_TILT_DEG);

const poses = Array.from({ length: STEPS + 1 }, (_, n) => ({ x: pathX(n), y: pathY(pathX(n)), tilt: tilt(pathX(n)), key: 0.05 + (n * 0.85) / STEPS }));
const LOWEST = poses.findIndex((p) => p.y === Math.max(...poses.map((q) => q.y)));
const first = poses[0];
const last = poses[STEPS];

// Keys: 0 (waiting off-screen), the 11 poses, 0.95 (faded out at the exit), 1 (back at the start, still faded out).
export const KEYS = [0, ...poses.map((p) => p.key), 0.95, 1];
export const FORK_X = [first.x, ...poses.map((p) => p.x), last.x, first.x];
export const FORK_Y = [first.y, ...poses.map((p) => p.y), last.y, first.y];
export const FORK_TILT_DEG = [first.tilt, ...poses.map((p) => p.tilt), last.tilt, first.tilt];
export const FORK_OPACITY = [0, ...poses.map(() => 1), 0, 0];
/** The scooped bite shows on the tines from the dip until the fork has gone. */
export const BITE_OPACITY = [0, ...poses.map((_, n) => (n > LOWEST ? 1 : 0)), 1, 0];
/** The heap looks scooped out while the bite is away, and fills back once the fork has left. */
export const HEAP_SCALE = [1, ...poses.map((_, n) => (n > LOWEST ? 0.8 : 1)), 1, 1];
/** The still frame for Reduce Motion: a few poses after the dip, bite on the tines. */
export const STILL_INDEX = LOWEST + 3;

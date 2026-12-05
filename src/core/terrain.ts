import { WORLD } from './config';
import { createNoise2D, fbm } from './noise';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * Sea-floor height field. Evaluated once into a grid; gameplay and rendering
 * both sample the grid bilinearly so a height query is O(1).
 *
 * The basin is a deep reef terrace (≈150 m below the surface line) cut by a
 * winding canyon (≈680 m) and a vast abyssal plain (≈1,940 m) in the north-east,
 * ringed by a wall that rises past the surface. From the terrace the floor drops
 * away into the dark: there is no shallow ground anywhere in the world.
 */
export class Terrain {
  readonly size: number;
  readonly res: number;
  private readonly heights: Float32Array;

  constructor(seed = 7, size: number = WORLD.terrainSize, res: number = WORLD.terrainSegments) {
    this.size = size;
    this.res = res;
    this.heights = new Float32Array((res + 1) * (res + 1));
    const noise = createNoise2D(seed);
    const detail = createNoise2D(seed + 11);
    for (let j = 0; j <= res; j++) {
      for (let i = 0; i <= res; i++) {
        const x = (i / res - 0.5) * size;
        const z = (j / res - 0.5) * size;
        this.heights[j * (res + 1) + i] = Terrain.shape(noise, detail, x, z);
      }
    }
  }

  /** Analytic shape: reef terrace, canyon, abyssal plain and the outer rim. */
  private static shape(
    noise: (x: number, y: number) => number,
    detail: (x: number, y: number) => number,
    x: number,
    z: number,
  ): number {
    // Reef terrace: rolling sand around 150 m down, where the dock and the reef stand.
    const shelf = WORLD.terraceY + fbm(noise, x * 0.012, z * 0.012, 4) * 7;
    const ripples = Math.sin(x * 0.55 + fbm(detail, x * 0.05, z * 0.05, 2) * 6) * 0.3;

    // A canyon winds west→east across the southern terrace and drops to ≈680 m depth.
    const axis = z + 52 - Math.sin(x * 0.016) * 26;
    const canyonT = Math.exp(-Math.pow(axis / 18, 2));
    const canyonFloor = -640 + fbm(detail, x * 0.03, z * 0.03, 3) * 60;

    // The abyssal plain in the north-east bottoms out at ≈1,940 m depth.
    const bd = Math.hypot((x - 62) * 0.9, (z + 70) * 1.05);
    const basinT = 1 - smooth(20, 52, bd);
    const basinFloor = WORLD.abyssY + fbm(detail, x * 0.025 + 4, z * 0.025, 3) * 45;

    // Outer rim: a superellipse bowl whose walls rise past the surface.
    const r = Math.pow(Math.pow(Math.abs(x), 4) + Math.pow(Math.abs(z), 4), 0.25);
    const wallT = smooth(WORLD.halfSize - 16, WORLD.halfSize + 34, r);

    let y = shelf + ripples;
    y += (canyonFloor - y) * smooth(0.05, 0.85, canyonT) * (1 - wallT);
    y += (basinFloor - y) * basinT * (1 - wallT);
    y += wallT * wallT * (3 - 2 * wallT) * (WORLD.surfaceY + 45 - WORLD.terraceY);
    return y;
  }

  heightAt(x: number, z: number): number {
    const res = this.res;
    const fx = (x / this.size + 0.5) * res;
    const fz = (z / this.size + 0.5) * res;
    const i = Math.min(res - 1, Math.max(0, Math.floor(fx)));
    const j = Math.min(res - 1, Math.max(0, Math.floor(fz)));
    const tx = Math.min(1, Math.max(0, fx - i));
    const tz = Math.min(1, Math.max(0, fz - j));
    const w = res + 1;
    const h00 = this.heights[j * w + i];
    const h10 = this.heights[j * w + i + 1];
    const h01 = this.heights[(j + 1) * w + i];
    const h11 = this.heights[(j + 1) * w + i + 1];
    return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
  }

  /** Raw grid value, used by the renderer to build the mesh without resampling. */
  gridHeight(i: number, j: number): number {
    return this.heights[j * (this.res + 1) + i];
  }
}

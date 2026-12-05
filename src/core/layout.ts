import { WORLD } from './config';
import { createRng, range, type Rng } from './noise';
import type { Terrain } from './terrain';

/**
 * Deterministic placement of reef set-pieces. The renderer turns these into
 * meshes; the simulation turns the solid ones into colliders.
 */

export interface Collider {
  x: number;
  y: number;
  z: number;
  r: number;
  /** Vertical capsule half-height; 0 means a sphere. */
  h: number;
}

export interface Rock { x: number; y: number; z: number; scale: number; stretch: number; rot: number; seed: number }
export interface CoralPlacement { kind: 'branch' | 'brain' | 'fan' | 'tube' | 'anemone' | 'plate'; x: number; y: number; z: number; scale: number; rot: number; hue: number }
export interface Kelp { x: number; y: number; z: number; height: number; phase: number }
export interface Column { x: number; y: number; z: number; height: number; radius: number; tilt: number; tiltDir: number; broken: boolean }
export interface Crystal { x: number; y: number; z: number; scale: number; hue: number }
export interface Arch { x: number; y: number; z: number; rot: number; span: number; height: number }

export interface ReefLayout {
  rocks: Rock[];
  corals: CoralPlacement[];
  kelp: Kelp[];
  seagrass: { x: number; y: number; z: number; rot: number; scale: number }[];
  columns: Column[];
  arches: Arch[];
  crystals: Crystal[];
  vents: { x: number; y: number; z: number }[];
  colliders: Collider[];
}

function inBasin(rng: Rng, margin: number): { x: number; z: number } {
  const e = WORLD.halfSize - margin;
  return { x: range(rng, -e, e), z: range(rng, -e, e) };
}

function tooClose(x: number, z: number, list: { x: number; z: number }[], d: number): boolean {
  for (const p of list) if ((p.x - x) ** 2 + (p.z - z) ** 2 < d * d) return true;
  return false;
}

const clampBasin = (v: number, margin: number) => Math.max(-(WORLD.halfSize - margin), Math.min(WORLD.halfSize - margin, v));

export function generateLayout(terrain: Terrain, seed = 42, density = 1): ReefLayout {
  const rng = createRng(seed);
  const colliders: Collider[] = [];
  const reserved: { x: number; z: number }[] = [{ x: WORLD.spawn.x, z: WORLD.spawn.z }];
  const columns: Column[] = [];
  const crystals: Crystal[] = [];
  const arches: Arch[] = [];

  /**
   * The reef only grows on the terrace. Down the canyon and out on the abyssal
   * plain there is no coral, no kelp and no sand ripples — just bare rock and
   * the glowing crystals that have no need of daylight.
   */
  const onTerrace = (x: number, z: number) => terrain.heightAt(x, z) > WORLD.terraceY - 70;

  /** A ruined ring of columns with an arch at its centre. */
  const buildRuin = (cx: number, cz: number, ring: number, radius: number, archSpan: number, archHeight: number) => {
    for (let i = 0; i < ring; i++) {
      const a = (i / ring) * Math.PI * 2 + 0.2;
      const x = cx + Math.cos(a) * radius;
      const z = cz + Math.sin(a) * radius;
      const broken = rng() < 0.45;
      const height = broken ? range(rng, 3, 7) : range(rng, 10, 13);
      const col: Column = {
        x, z, y: terrain.heightAt(x, z) - 0.6, height, radius: 0.85,
        tilt: rng() < 0.3 ? range(rng, 0.05, 0.22) : 0, tiltDir: range(rng, 0, Math.PI * 2), broken,
      };
      columns.push(col);
      colliders.push({ x, y: col.y + height / 2, z, r: 1.1, h: height / 2 });
    }
    const arch = { x: cx, y: terrain.heightAt(cx, cz) - 0.5, z: cz, rot: rng() * Math.PI, span: archSpan, height: archHeight };
    for (const side of [-1, 1]) {
      const x = arch.x + Math.cos(arch.rot) * side * arch.span * 0.5;
      const z = arch.z - Math.sin(arch.rot) * side * arch.span * 0.5;
      colliders.push({ x, y: arch.y + arch.height / 2, z, r: 1.5, h: arch.height / 2 });
    }
    reserved.push({ x: cx, z: cz });
    arches.push(arch);
    return arch;
  };

  // Home ruin north of spawn, a drowned temple to the east and a spire field to the south-west.
  buildRuin(-6, -22, 11, 15, 9, 11);
  buildRuin(44, -18, 9, 13, 11, 13);
  buildRuin(-58, 62, 7, 9, 8, 10);

  const rocks: Rock[] = [];
  for (let i = 0; i < Math.round(104 * density); i++) {
    const p = inBasin(rng, 4);
    if (tooClose(p.x, p.z, reserved, 12)) continue;
    if (!onTerrace(p.x, p.z)) continue;
    const scale = rng() < 0.2 ? range(rng, 3.2, 5.5) : range(rng, 1, 2.8);
    const y = terrain.heightAt(p.x, p.z) - scale * 0.25;
    rocks.push({ x: p.x, y, z: p.z, scale, stretch: range(rng, 0.55, 1), rot: range(rng, 0, Math.PI * 2), seed: Math.floor(rng() * 1e6) });
    if (scale > 1.6) colliders.push({ x: p.x, y: y + scale * 0.3, z: p.z, r: scale * 0.85, h: 0 });
  }

  const corals: CoralPlacement[] = [];
  const kinds: CoralPlacement['kind'][] = ['branch', 'brain', 'fan', 'tube', 'anemone', 'plate'];
  // Corals cluster around rocks so the reef reads as patches, not confetti.
  for (const rock of rocks) {
    const n = Math.floor(range(rng, 2, 7));
    for (let k = 0; k < n; k++) {
      const a = range(rng, 0, Math.PI * 2);
      const d = rock.scale * range(rng, 0.8, 2.2);
      const x = rock.x + Math.cos(a) * d;
      const z = rock.z + Math.sin(a) * d;
      if (Math.abs(x) > WORLD.halfSize - 2 || Math.abs(z) > WORLD.halfSize - 2) continue;
      if (!onTerrace(x, z)) continue;
      corals.push({
        kind: kinds[Math.floor(rng() * kinds.length)], x, y: terrain.heightAt(x, z) - 0.1, z,
        scale: range(rng, 0.7, 1.6), rot: range(rng, 0, Math.PI * 2), hue: rng(),
      });
    }
  }
  for (let i = 0; i < Math.round(140 * density); i++) {
    const p = inBasin(rng, 3);
    if (!onTerrace(p.x, p.z)) continue;
    corals.push({
      kind: kinds[Math.floor(rng() * kinds.length)], x: p.x, y: terrain.heightAt(p.x, p.z) - 0.1, z: p.z,
      scale: range(rng, 0.6, 1.3), rot: range(rng, 0, Math.PI * 2), hue: rng(),
    });
  }

  const kelp: Kelp[] = [];
  const kelpForests = [
    { x: 34, z: -30 }, { x: -38, z: 20 }, { x: 30, z: 38 }, { x: -40, z: -40 },
    { x: 78, z: -16 }, { x: -82, z: -66 }, { x: 86, z: 72 }, { x: -74, z: 86 }, { x: 2, z: -96 },
  ];
  for (const f of kelpForests) {
    for (let i = 0; i < Math.round(28 * density); i++) {
      const x = clampBasin(f.x + range(rng, -11, 11), 3);
      const z = clampBasin(f.z + range(rng, -11, 11), 3);
      if (!onTerrace(x, z)) continue;
      kelp.push({ x, z, y: terrain.heightAt(x, z) - 0.2, height: range(rng, 12, 26), phase: range(rng, 0, Math.PI * 2) });
    }
  }

  const seagrass: ReefLayout['seagrass'] = [];
  for (let i = 0; i < Math.round(1800 * density); i++) {
    const cx = range(rng, -WORLD.halfSize, WORLD.halfSize);
    const cz = range(rng, -WORLD.halfSize, WORLD.halfSize);
    if (!onTerrace(cx, cz)) continue;
    seagrass.push({ x: cx, z: cz, y: terrain.heightAt(cx, cz) - 0.05, rot: range(rng, 0, Math.PI), scale: range(rng, 0.5, 1.4) });
  }

  for (const ruin of reserved) {
    for (let i = 0; i < 8; i++) {
      const a = range(rng, 0, Math.PI * 2);
      const x = ruin.x + Math.cos(a) * range(rng, 3, 11);
      const z = ruin.z + Math.sin(a) * range(rng, 3, 11);
      crystals.push({ x, z, y: terrain.heightAt(x, z) - 0.3, scale: range(rng, 0.6, 1.8), hue: range(rng, 0.45, 0.58) });
    }
  }

  // The abyssal plain is not empty: crystal fields glow out in the black, far
  // below any diver who has not gone looking for them.
  for (let i = 0; i < 70; i++) {
    const p = inBasin(rng, 6);
    const y = terrain.heightAt(p.x, p.z);
    if (y > WORLD.terraceY - 260) continue;
    crystals.push({ x: p.x, z: p.z, y: y - 0.3, scale: range(rng, 1.2, 4.2), hue: rng() < 0.35 ? range(rng, 0.7, 0.82) : range(rng, 0.45, 0.58) });
  }

  const vents = [
    { x: 22, z: -8 }, { x: -24, z: 34 }, { x: 8, z: 44 }, { x: 70, z: 12 },
    { x: -66, z: -18 }, { x: 44, z: 74 }, { x: -34, z: -82 }, { x: 92, z: -34 },
  ].filter((v) => onTerrace(v.x, v.z)).map((v) => ({ ...v, y: terrain.heightAt(v.x, v.z) }));
  // Hydrothermal vents on the abyssal plain, 1,900 m down.
  for (const v of [{ x: 52, z: -66 }, { x: 72, z: -56 }, { x: 66, z: -86 }, { x: 44, z: -78 }]) {
    vents.push({ ...v, y: terrain.heightAt(v.x, v.z) });
  }

  return { rocks, corals, kelp, seagrass, columns, arches, crystals, vents, colliders };
}

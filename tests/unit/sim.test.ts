import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { COIN, ECONOMY, FISH, FOOD, SIM, SUB, VEILFIN, WORLD } from '../../src/core/config';
import { generateLayout } from '../../src/core/layout';
import { idleInput, megaBody, Sim, type Megafauna, type MegafaunaKind, type SimInput } from '../../src/core/sim';
import { Terrain } from '../../src/core/terrain';

const terrain = new Terrain(7, 120, 80);
const layout = generateLayout(terrain);
/** A terrain that includes the abyssal plain, for the megafauna's depth band. */
const deepTerrain = new Terrain(7, 300, 160);

function run(sim: Sim, seconds: number, input: Partial<SimInput> = {}): void {
  const inp = { ...idleInput(), ...input };
  const steps = Math.round(seconds / SIM.step);
  for (let i = 0; i < steps; i++) sim.step(inp, SIM.step);
}

describe('megafauna', () => {
  it('places whale, shark and manta away from the home reef', () => {
    const sim = Sim.newGame(terrain, [], 41);
    const kinds = new Set(sim.megafauna.map((m) => m.kind));
    expect(kinds.has('whale')).toBe(true);
    expect(kinds.has('shark')).toBe(true);
    expect(kinds.has('manta')).toBe(true);
    for (const m of sim.megafauna) expect(Math.hypot(m.pos.x, m.pos.z)).toBeGreaterThan(20);
  });

  it('swims without sinking into the sea floor', () => {
    const sim = Sim.newGame(terrain, [], 42);
    run(sim, 30);
    for (const m of sim.megafauna) {
      expect(m.pos.y).toBeGreaterThanOrEqual(terrain.heightAt(m.pos.x, m.pos.z) - 0.001);
      expect(Math.abs(m.pos.x)).toBeLessThanOrEqual(WORLD.halfSize);
      expect(Math.abs(m.pos.z)).toBeLessThanOrEqual(WORLD.halfSize);
    }
  });

  it('keeps the giants in open mid-water, far above the floor and below the surface', () => {
    const sim = Sim.newGame(deepTerrain, [], 44);
    const input = idleInput();
    for (let i = 0; i < Math.round(180 / SIM.step); i++) {
      sim.step(input, SIM.step);
      if (i % 30 !== 0) continue;
      for (const m of sim.megafauna) {
        const floor = deepTerrain.heightAt(m.pos.x, m.pos.z);
        expect(floor + 10, `${m.kind} near the floor`).toBeLessThanOrEqual(m.pos.y + 0.01);
        // No giant dives below the reef terrace, however deep the ground under it is.
        expect(m.pos.y, `${m.kind} below the terrace`).toBeGreaterThan(WORLD.terraceY + 15);
        expect(m.pos.y).toBeLessThanOrEqual(WORLD.ceilingY);
      }
    }
    const whales = sim.megafauna.filter((m) => m.kind === 'whale');
    expect(whales.length).toBeGreaterThan(0);
    for (const w of whales) expect(w.pos.y).toBeGreaterThan(WORLD.terraceY + 50);
  });

  it('steers around ruin pillars and arch legs instead of swimming through them', () => {
    const sim = Sim.newGame(terrain, layout.colliders, 43);
    const input = idleInput();
    const steps = Math.round(90 / SIM.step);
    for (let i = 0; i < steps; i++) {
      sim.step(input, SIM.step);
      if (i % 6 !== 0) continue;
      for (const m of sim.megafauna) {
        const pad = m.size * 0.16;
        for (const c of layout.colliders) {
          const half = c.h > 0 ? c.h : c.r;
          if (Math.abs(m.pos.y - c.y) > half + pad) continue;
          const d = Math.hypot(m.pos.x - c.x, m.pos.z - c.z);
          // A few millimetres of slip where two pillars push back against each other is fine at this size.
          expect(d, `${m.kind} inside a ruin at step ${i}`).toBeGreaterThanOrEqual(c.r + pad - 0.05);
        }
      }
    }
  });
});

describe('the sub against a giant', () => {
  /**
   * One animal on a long straight run down -Z, with the sub parked in front of its
   * nose — or far off to the side, for a control run where nothing meets.
   */
  function meeting(kind: MegafaunaKind, inTheWay: boolean): { sim: Sim; m: Megafauna } {
    const sim = new Sim(terrain, [], 51);
    sim.fish = [];
    sim.pellets = [];
    const m = sim.megafauna.find((a) => a.kind === kind)!;
    sim.megafauna = [m];
    const y = -20;
    m.pos.set(0, y, 0);
    m.vel.set(0, 0, -5.2);
    m.heading = 0; // nose down -Z
    m.wander.set(0, y, -100);
    m.timer = 1e6;
    const nose = -(megaBody(m).along + SUB.radius) + 0.5;
    sim.sub.pos.set(inTheWay ? 0.5 : 60, y, inTheWay ? nose : 90);
    sim.sub.vel.set(0, 0, 0);
    return { sim, m };
  }

  /** >1 outside the animal, <1 inside the ellipsoid its body fills. */
  function bodyDepth(m: Megafauna, p: Vector3): number {
    const b = megaBody(m);
    const fx = -Math.sin(m.heading), fz = -Math.cos(m.heading);
    const rx = Math.cos(m.heading), rz = -Math.sin(m.heading);
    const dx = p.x - m.pos.x, dy = p.y - m.pos.y, dz = p.z - m.pos.z;
    const along = dx * fx + dz * fz;
    const side = dx * rx + dz * rz;
    const ax = b.along + SUB.radius, ay = b.tall + SUB.radius, ar = b.wide + SUB.radius;
    return (along / ax) ** 2 + (dy / ay) ** 2 + (side / ar) ** 2;
  }

  for (const kind of ['whale', 'shark', 'manta'] as const) {
    it(`lets a ${kind} swim its own course and throws the sub off it`, () => {
      const hit = meeting(kind, true);
      const control = meeting(kind, false);
      const y0 = hit.m.pos.y;
      const start = hit.sim.sub.pos.clone();
      let maxSpeed = 0;
      let prevZ = hit.m.pos.z;
      for (let i = 0; i < Math.round(2.5 / SIM.step); i++) {
        hit.sim.step(idleInput(), SIM.step);
        control.sim.step(idleInput(), SIM.step);
        // The hull never ends a step inside the animal.
        expect(bodyDepth(hit.m, hit.sim.sub.pos), `inside the ${kind} at step ${i}`).toBeGreaterThanOrEqual(1 - 1e-9);
        // The animal tracks its own course every step, never stalling or backing up.
        expect(hit.m.pos.z, `the ${kind} stalled at step ${i}`).toBeLessThan(prevZ);
        prevZ = hit.m.pos.z;
        maxSpeed = Math.max(maxSpeed, hit.sim.sub.vel.length());
      }
      // Contact really happened, and the hull felt it.
      expect(hit.sim.drainEvents().some((e) => e.type === 'bump')).toBe(true);
      // The animal is untouched: same place, same velocity, same heading as the run
      // where the sub was nowhere near it.
      expect(hit.m.pos.distanceTo(control.m.pos)).toBeLessThan(1e-9);
      expect(hit.m.vel.distanceTo(control.m.vel)).toBeLessThan(1e-9);
      expect(hit.m.heading).toBeCloseTo(control.m.heading, 9);
      expect(hit.m.pos.y).toBeCloseTo(y0, 6);
      // The sub was flung clear rather than carried along or wedged: it picked up
      // speed, moved off its mark, and shed past the animal's nose instead of surfing it.
      expect(maxSpeed).toBeGreaterThan(1.5);
      expect(hit.sim.sub.pos.distanceTo(start)).toBeGreaterThan(1.5);
      const body = megaBody(hit.m);
      expect(hit.sim.sub.pos.z - hit.m.pos.z).toBeGreaterThan(-body.along);
    });
  }
});

describe('new game', () => {
  it('starts with a small reef, starting coins and a full hopper', () => {
    const sim = Sim.newGame(terrain, layout.colliders, 1);
    expect(sim.fish).toHaveLength(8);
    expect(sim.coins).toBe(ECONOMY.startingCoins);
    expect(sim.hopper).toBe(sim.hopperCapacity);
  });
});

describe('submarine', () => {
  it('moves forward relative to the camera', () => {
    const sim = Sim.newGame(terrain, [], 2);
    const z0 = sim.sub.pos.z;
    run(sim, 1, { moveY: 1, cameraYaw: 0 });
    expect(sim.sub.pos.z).toBeLessThan(z0 - 3); // camera at yaw 0 looks down -Z
  });

  it('climbs when the camera looks up and the stick is pushed forward', () => {
    const sim = Sim.newGame(terrain, [], 31);
    sim.sub.pos.set(0, WORLD.terraceY + 10, 18); // over the terrace, far from the ceiling
    const y0 = sim.sub.pos.y;
    run(sim, 1.5, { moveY: 1, cameraYaw: 0, cameraPitch: -0.9 });
    expect(sim.sub.pos.y).toBeGreaterThan(y0 + 4);
  });

  it('starts in deep water over the reef terrace, with the floor far below the surface', () => {
    const sim = Sim.newGame(deepTerrain, [], 45);
    expect(WORLD.surfaceY - sim.sub.pos.y).toBeGreaterThan(100);
    // Near enough the terrace to meet the fish, and far above the abyss.
    expect(sim.sub.pos.y).toBeGreaterThan(WORLD.terraceY + 5);
    expect(sim.sub.pos.y).toBeLessThan(WORLD.terraceY + 30);
    expect(deepTerrain.heightAt(sim.sub.pos.x, sim.sub.pos.z)).toBeGreaterThan(WORLD.terraceY - 20);
  });

  it('dives when the camera looks down', () => {
    const sim = Sim.newGame(terrain, [], 32);
    const y0 = sim.sub.pos.y;
    run(sim, 1.5, { moveY: 1, cameraYaw: 0, cameraPitch: 0.9 });
    expect(sim.sub.pos.y).toBeLessThan(y0 - 3);
  });

  it('boost goes further than cruising', () => {
    const a = Sim.newGame(terrain, [], 3);
    const b = Sim.newGame(terrain, [], 3);
    run(a, 1, { moveY: 1 });
    run(b, 1, { moveY: 1, boost: true });
    expect(b.sub.pos.distanceTo(b.sub.vel.clone().set(0, 12, 18))).toBeGreaterThan(0);
    expect(WORLD.spawn.z - b.sub.pos.z).toBeGreaterThan(WORLD.spawn.z - a.sub.pos.z);
  });

  it('never leaves the basin or sinks into the floor', () => {
    const sim = Sim.newGame(terrain, layout.colliders, 4);
    run(sim, 20, { moveX: 1, moveY: 1, rise: -1, boost: true });
    const p = sim.sub.pos;
    expect(Math.abs(p.x)).toBeLessThanOrEqual(WORLD.halfSize);
    expect(Math.abs(p.z)).toBeLessThanOrEqual(WORLD.halfSize);
    expect(p.y).toBeGreaterThanOrEqual(terrain.heightAt(p.x, p.z) + WORLD.floorClearance - 1e-6);
  });

  it('respects the ceiling', () => {
    const sim = Sim.newGame(terrain, [], 5);
    run(sim, 10, { rise: 1 });
    expect(sim.sub.pos.y).toBeLessThanOrEqual(WORLD.ceilingY);
  });

  it('is pushed out of colliders', () => {
    const sim = Sim.newGame(terrain, [], 6);
    const col = { x: 0, y: 12, z: 10, r: 3, h: 0 };
    const withCol = new Sim(terrain, [col], 6);
    withCol.sub.pos.set(0, 12, 10.5);
    withCol.constrain(withCol.sub.pos, withCol.sub.vel, SUB.radius);
    expect(withCol.sub.pos.distanceTo({ x: 0, y: 12, z: 10 } as never)).toBeGreaterThanOrEqual(col.r + SUB.radius - 1e-6);
    expect(sim).toBeTruthy();
  });
});

describe('feeding', () => {
  it('drops pellets from the hopper while feeding', () => {
    const sim = Sim.newGame(terrain, [], 7);
    run(sim, 0.5, { feed: true });
    expect(sim.pellets.length).toBeGreaterThan(2);
    expect(sim.hopper).toBeLessThan(sim.hopperCapacity);
    expect(sim.stats.pelletsDropped).toBe(sim.pellets.length);
  });

  it('warns once when the hopper runs dry', () => {
    const sim = Sim.newGame(terrain, [], 8);
    sim.hopper = 0;
    run(sim, 0.3, { feed: true });
    const empties = sim.drainEvents().filter((e) => e.type === 'hopper-empty');
    expect(empties).toHaveLength(1);
  });

  it('hungry fish eat pellets, get fuller and grow', () => {
    const sim = Sim.newGame(terrain, [], 9);
    for (const f of sim.fish) f.hunger = 0.9;
    const before = sim.fish.reduce((s, f) => s + f.hunger, 0);
    let ate = 0;
    let grew = 0;
    for (let i = 0; i < 25; i++) {
      run(sim, 1, { feed: i < 20 });
      for (const e of sim.drainEvents()) {
        if (e.type === 'eat') ate++;
        if (e.type === 'grow') grew++;
      }
    }
    const after = sim.fish.reduce((s, f) => s + f.hunger, 0);
    expect(ate).toBeGreaterThan(5);
    expect(after).toBeLessThan(before);
    expect(grew).toBeGreaterThan(0);
  });

  it('pellets settle on the floor and dissolve', () => {
    const sim = Sim.newGame(terrain, [], 10);
    sim.fish = [];
    run(sim, 0.2, { feed: true });
    expect(sim.pellets.length).toBeGreaterThan(0);
    run(sim, FOOD.lifetime + 1);
    expect(sim.pellets).toHaveLength(0);
  });
});

describe('coins', () => {
  it('fed fish drop coins over time', () => {
    const sim = Sim.newGame(terrain, [], 11);
    for (const f of sim.fish) { f.hunger = 0; f.coinTimer = 0; }
    run(sim, 20);
    const drops = sim.drainEvents().filter((e) => e.type === 'drop');
    expect(drops.length).toBeGreaterThan(0);
  });

  it('starving fish stop paying', () => {
    const sim = Sim.newGame(terrain, [], 12);
    for (const f of sim.fish) { f.hunger = 1; f.coinTimer = 0; }
    run(sim, 20);
    expect(sim.drainEvents().filter((e) => e.type === 'drop')).toHaveLength(0);
  });

  it('the magnet pulls nearby coins in and banks them', () => {
    const sim = Sim.newGame(terrain, [], 13);
    sim.fish = [];
    const start = sim.coins;
    sim.coinList.push({ id: 999, pos: sim.sub.pos.clone().add({ x: 3, y: 0, z: 0 } as never), value: 25, tier: 2, age: 0, resting: false, highlight: 0, spin: 0 });
    run(sim, 1.5);
    expect(sim.coins).toBe(start + 25);
    expect(sim.stats.coinsCollected).toBe(1);
  });

  it('coins out of range sink and eventually expire', () => {
    const sim = Sim.newGame(terrain, [], 14);
    sim.fish = [];
    sim.coinList.push({ id: 5, pos: sim.sub.pos.clone().add({ x: 30, y: 5, z: 0 } as never), value: 3, tier: 0, age: 0, resting: false, highlight: 0, spin: 0 });
    run(sim, 60);
    expect(sim.coinList[0]?.resting).toBe(true);
    run(sim, COIN.lifetime);
    expect(sim.coinList).toHaveLength(0);
  });
});

describe('shop', () => {
  it('buys a species, deducts the price and raises the next price', () => {
    const sim = Sim.newGame(terrain, [], 15);
    sim.coins = 500;
    const price = sim.priceOf('clown');
    expect(sim.buySpecies('clown')).toEqual({ ok: true });
    expect(sim.coins).toBe(500 - price);
    expect(sim.priceOf('clown')).toBeGreaterThan(price);
  });

  it('refuses without funds, when locked, or when the reef is full', () => {
    const sim = Sim.newGame(terrain, [], 16);
    sim.coins = 0;
    expect(sim.buySpecies('clown')).toEqual({ ok: false, reason: 'funds' });
    sim.coins = 1e6;
    expect(sim.buySpecies('slopfish')).toEqual({ ok: false, reason: 'locked' });
    expect(sim.buySpecies('veilfin')).toEqual({ ok: false, reason: 'locked' });
    while (sim.fish.length < FISH.maxResidents) sim.addFish('glimmer');
    expect(sim.buySpecies('glimmer')).toEqual({ ok: false, reason: 'full' });
  });

  it('upgrades apply and cap at max level', () => {
    const sim = Sim.newGame(terrain, [], 17);
    sim.coins = 1e6;
    const r0 = sim.magnetRadius;
    expect(sim.buyUpgrade('magnet').ok).toBe(true);
    expect(sim.magnetRadius).toBeGreaterThan(r0);
    for (let i = 0; i < 10; i++) sim.buyUpgrade('magnet');
    expect(sim.upgrades.magnet).toBe(4);
    expect(sim.buyUpgrade('magnet')).toEqual({ ok: false, reason: 'maxed' });
    sim.buyUpgrade('hopper');
    expect(sim.hopper).toBe(sim.hopperCapacity);
  });

  it('buying valuable fish advances the reef tier', () => {
    const sim = Sim.newGame(terrain, [], 18);
    sim.coins = 1e6;
    const t0 = sim.tier;
    for (let i = 0; i < 10; i++) sim.buySpecies('clown');
    expect(sim.tier).toBeGreaterThan(t0);
    expect(sim.drainEvents().some((e) => e.type === 'tier')).toBe(true);
  });
});

describe('sonar and the Veilfin', () => {
  it('a ping highlights nearby fish and respects cooldown', () => {
    const sim = Sim.newGame(terrain, [], 19);
    run(sim, 2, { sonar: true });
    expect(sim.drainEvents().filter((e) => e.type === 'sonar')).toHaveLength(1);
    expect(sim.fish.some((f) => f.highlight > 0)).toBe(true);
    expect(sim.sonarCooldown).toBeGreaterThan(0);
  });

  it('the Veilfin appears, and takes a pellet only once revealed', () => {
    const sim = Sim.newGame(terrain, [], 20);
    sim.veilfin.timer = 0.01;
    run(sim, 0.1);
    const vf = sim.veilfin.fish!;
    expect(vf).toBeTruthy();
    // Park the sub on top of it and feed without sonar: nothing happens.
    sim.sub.pos.copy(vf.pos).add({ x: 0, y: 2.2, z: 0 } as never);
    vf.highlight = 0;
    sim.pellets.push({ id: 1, pos: vf.pos.clone(), vel: vf.vel.clone().set(0, 0, 0), age: 0, rest: 0, dead: false });
    sim.step(idleInput(), SIM.step);
    expect(sim.veilfin.fed).toBe(false);
    // Reveal it: it eats and pays a pearl.
    vf.highlight = 5;
    sim.pellets.push({ id: 2, pos: vf.pos.clone(), vel: vf.vel.clone().set(0, 0, 0), age: 0, rest: 0, dead: false });
    sim.step(idleInput(), SIM.step);
    expect(sim.veilfin.fed).toBe(true);
    expect(sim.drainEvents().some((e) => e.type === 'veilfin-fed' && e.value === VEILFIN.reward)).toBe(true);
    expect(sim.coinList.some((c) => c.value === VEILFIN.reward)).toBe(true);
  });
});

describe('attract mode', () => {
  it('title-screen steps do not count as play time', () => {
    const sim = Sim.newGame(terrain, [], 22);
    for (let i = 0; i < 120; i++) sim.step(idleInput(), SIM.step, true);
    expect(sim.stats.playTime).toBe(0);
    expect(sim.time).toBeGreaterThan(1.9);
  });
});

describe('persistence', () => {
  it('round-trips through a save', () => {
    const sim = Sim.newGame(terrain, [], 21);
    sim.coins = 321;
    sim.upgrades.propeller = 2;
    sim.fish[0].growth = 0.5;
    const data = sim.toSave();
    const loaded = Sim.fromSave(terrain, [], JSON.parse(JSON.stringify(data)), 21);
    expect(loaded.coins).toBe(321);
    expect(loaded.upgrades.propeller).toBe(2);
    expect(loaded.fish).toHaveLength(sim.fish.length);
    expect(loaded.fish[0].growth).toBeCloseTo(0.5);
  });
});

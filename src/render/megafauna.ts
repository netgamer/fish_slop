import {
  BoxGeometry, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, Shape, SphereGeometry,
} from 'three';
import type { Megafauna, Sim } from '../core/sim';

/**
 * Whale, shark and manta models built from primitives so they stay cheap on a
 * phone, with moving tails and wings. They are ambient: no collision, no loot.
 */

interface Actor {
  m: Megafauna;
  root: Group;
  tail: Group | null;
  wingL: Group | null;
  wingR: Group | null;
  body: Group;
  mats: MeshStandardMaterial[];
}

const skin = (color: string) =>
  new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.12, roughness: 0.66, metalness: 0.05 });

export class MegafaunaRenderer {
  readonly group = new Group();
  private actors: Actor[] = [];
  private built = false;

  /** One extruded fin blade: a rounded triangle in the XZ plane. */
  private blade(len: number, width: number, mat: MeshStandardMaterial): Mesh {
    const s = new Shape();
    s.moveTo(0, 0);
    s.lineTo(width, len * 0.15);
    s.quadraticCurveTo(width * 0.9, len * 0.62, width * 0.1, len);
    s.lineTo(0, len * 0.92);
    s.quadraticCurveTo(-width * 0.35, len * 0.5, 0, 0);
    const g = new ExtrudeGeometry(s, { depth: len * 0.035, bevelEnabled: false, curveSegments: 5 });
    g.rotateX(Math.PI / 2);
    g.translate(0, 0, -len * 0.46);
    return new Mesh(g, mat);
  }

  private buildWhale(L: number): { root: Group; tail: Group; body: Group } {
    const root = new Group();
    const body = new Group();
    root.add(body);
    const back = skin('#41697a');
    const belly = skin('#a9bfc0');

    const hull = new Mesh(new SphereGeometry(1, 26, 18), back);
    hull.scale.set(L * 0.115, L * 0.1, L * 0.46);
    hull.position.z = L * 0.02;
    body.add(hull);

    const head = new Mesh(new SphereGeometry(1, 20, 14), back);
    head.scale.set(L * 0.088, L * 0.075, L * 0.2);
    head.position.set(0, L * 0.005, -L * 0.4);
    body.add(head);

    const jaw = new Mesh(new SphereGeometry(1, 18, 12), belly);
    jaw.scale.set(L * 0.075, L * 0.045, L * 0.19);
    jaw.position.set(0, -L * 0.045, -L * 0.4);
    body.add(jaw);

    const under = new Mesh(new SphereGeometry(1, 18, 12), belly);
    under.scale.set(L * 0.098, L * 0.06, L * 0.34);
    under.position.set(0, -L * 0.052, -L * 0.02);
    body.add(under);

    const finMat = skin('#2b4653');
    {
    const dorsal = this.blade(L * 0.1, L * 0.045, finMat);
    dorsal.position.set(0, L * 0.075, L * 0.08);
    dorsal.rotation.x = -0.55;
    body.add(dorsal);

    for (const side of [-1, 1]) {
      const fin = this.blade(L * 0.22, L * 0.1, finMat);
      fin.position.set(side * L * 0.07, -L * 0.03, -L * 0.2);
      fin.rotation.set(Math.PI / 2, 0, side * 1.15);
      body.add(fin);
    }
    }

    const tail = new Group();
    tail.position.set(0, 0, L * 0.4);
    body.add(tail);

    const stock = new Mesh(new CylinderGeometry(L * 0.018, L * 0.055, L * 0.28, 10), back);
    stock.rotation.x = Math.PI / 2;
    stock.position.z = L * 0.12;
    tail.add(stock);

    for (const side of [-1, 1]) {
      const fluke = new Mesh(new BoxGeometry(L * 0.24, L * 0.012, L * 0.09), back);
      fluke.position.set(side * L * 0.1, 0, L * 0.26);
      fluke.rotation.y = side * 0.42;
      tail.add(fluke);
    }
    return { root, tail, body };
  }

  private buildShark(L: number): { root: Group; tail: Group; body: Group } {
    const root = new Group();
    const body = new Group();
    root.add(body);
    const back = skin('#5f7682');
    const belly = skin('#ccd8d8');

    const hull = new Mesh(new SphereGeometry(1, 22, 16), back);
    hull.scale.set(L * 0.085, L * 0.095, L * 0.5);
    body.add(hull);

    const snout = new Mesh(new ConeGeometry(L * 0.075, L * 0.28, 16), back);
    snout.rotation.x = -Math.PI / 2;
    snout.position.z = -L * 0.56;
    body.add(snout);

    const jaw = new Mesh(new SphereGeometry(1, 16, 10), belly);
    jaw.scale.set(L * 0.06, L * 0.04, L * 0.26);
    jaw.position.set(0, -L * 0.05, -L * 0.16);
    body.add(jaw);

    const finMat = skin('#41535c');
    const dorsal = this.blade(L * 0.28, L * 0.06, finMat);
    dorsal.position.set(0, L * 0.085, -L * 0.02);
    dorsal.rotation.x = -0.45;
    body.add(dorsal);

    for (const side of [-1, 1]) {
      const fin = this.blade(L * 0.26, L * 0.11, finMat);
      fin.position.set(side * L * 0.06, -L * 0.02, -L * 0.1);
      fin.rotation.set(Math.PI / 2, 0, side * 1.25);
      body.add(fin);
    }

    const tail = new Group();
    tail.position.set(0, 0, L * 0.42);
    body.add(tail);
    const stock = new Mesh(new CylinderGeometry(L * 0.03, L * 0.06, L * 0.24, 10), back);
    stock.rotation.x = Math.PI / 2;
    stock.position.z = L * 0.1;
    tail.add(stock);
    const upper = this.blade(L * 0.4, L * 0.09, finMat);
    upper.position.set(0, 0, L * 0.16);
    upper.rotation.x = -0.5;
    tail.add(upper);
    const lower = this.blade(L * 0.26, L * 0.07, finMat);
    lower.position.set(0, 0, L * 0.16);
    lower.rotation.x = -2.5;
    tail.add(lower);
    return { root, tail, body };
  }

  private buildManta(L: number): { root: Group; tail: Group; body: Group; wingL: Group; wingR: Group } {
    const root = new Group();
    const body = new Group();
    root.add(body);
    const back = skin('#2f4b5b');
    const belly = skin('#8ba0a8');

    const hull = new Mesh(new SphereGeometry(1, 20, 12), back);
    hull.scale.set(L * 0.16, L * 0.035, L * 0.3);
    body.add(hull);
    const under = new Mesh(new SphereGeometry(1, 16, 10), belly);
    under.scale.set(L * 0.14, L * 0.02, L * 0.26);
    under.position.y = -L * 0.016;
    body.add(under);

    // Head fins either side of the mouth.
    for (const side of [-1, 1]) {
      const horn = new Mesh(new ConeGeometry(L * 0.02, L * 0.1, 8), back);
      horn.rotation.x = -Math.PI / 2;
      horn.position.set(side * L * 0.045, -L * 0.005, -L * 0.3);
      body.add(horn);
    }

    const wing = (side: number): Group => {
      const g = new Group();
      g.position.set(side * L * 0.06, 0, 0);
      const shape = new Shape();
      shape.moveTo(0, -L * 0.24);
      shape.lineTo(side * L * 0.52, -L * 0.16);
      shape.quadraticCurveTo(side * L * 0.6, 0, side * L * 0.44, L * 0.12);
      shape.lineTo(0, L * 0.22);
      shape.closePath();
      const mesh = new Mesh(new ExtrudeGeometry(shape, { depth: L * 0.012, bevelEnabled: false, curveSegments: 8 }), back);
      mesh.rotation.x = Math.PI / 2;
      g.add(mesh);
      body.add(g);
      return g;
    };
    const wingL = wing(-1);
    const wingR = wing(1);

    const tail = new Group();
    tail.position.set(0, 0, L * 0.26);
    body.add(tail);
    const whip = new Mesh(new CylinderGeometry(L * 0.004, L * 0.012, L * 0.6, 6), back);
    whip.rotation.x = Math.PI / 2;
    whip.position.z = L * 0.3;
    tail.add(whip);
    return { root, tail, body, wingL, wingR };
  }

  private build(sim: Sim): void {
    this.built = true;
    for (const m of sim.megafauna) {
      const made = m.kind === 'whale' ? this.buildWhale(m.size)
        : m.kind === 'shark' ? this.buildShark(m.size)
          : this.buildManta(m.size);
      made.root.position.copy(m.pos);
      this.group.add(made.root);
      const mats: MeshStandardMaterial[] = [];
      made.root.traverse((o) => {
        const mesh = o as Mesh;
        if (mesh.isMesh && mesh.material instanceof MeshStandardMaterial) mats.push(mesh.material);
      });
      this.actors.push({
        m, root: made.root, body: made.body, mats,
        tail: made.tail,
        wingL: (made as { wingL?: Group }).wingL ?? null,
        wingR: (made as { wingR?: Group }).wingR ?? null,
      });
    }
  }

  update(sim: Sim, time: number, depth: number, camera: { x: number; y: number; z: number }): void {
    if (!this.built) this.build(sim);
    for (const a of this.actors) {
      const m = a.m;
      a.root.position.copy(m.pos);
      // If a giant drifts right onto the lens, skip it rather than filling the screen with skin.
      const dx = m.pos.x - camera.x;
      const dy = m.pos.y - camera.y;
      const dz = m.pos.z - camera.z;
      a.root.visible = dx * dx + dy * dy + dz * dz > 400;
      a.root.rotation.y = m.heading;
      // Banking into turns and the slow rise and fall of a large body.
      a.body.rotation.z = Math.sin(time * 0.4 + m.phase) * 0.05;
      a.body.rotation.x = Math.sin(time * 0.33 + m.phase * 1.7) * 0.04;
      if (a.tail) {
        const amp = m.kind === 'shark' ? 0.42 : m.kind === 'manta' ? 0.1 : 0.22;
        a.tail.rotation.y = Math.sin(m.phase) * amp;
      }
      if (a.wingL && a.wingR) {
        const flap = Math.sin(m.phase * 0.9) * 0.55;
        a.wingL.rotation.z = flap;
        a.wingR.rotation.z = -flap;
      }
      // Sheet glow: keeps a whale readable far below the last sunlight.
      const glow = 0.1 + depth * 0.8;
      for (const mat of a.mats) mat.emissiveIntensity = glow;
    }
  }
}

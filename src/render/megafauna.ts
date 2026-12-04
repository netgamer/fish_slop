import {
  AnimationClip, AnimationMixer, Box3, Group, Mesh, MeshStandardMaterial, Object3D, Vector3,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Megafauna, MegafaunaKind, Sim } from '../core/sim';

/**
 * Whale, shark and manta use real assets instead of primitives: Quaternius'
 * low-poly CC0 "Animated Fish Bundle" (one skinned mesh and a hand-keyed Swim
 * clip per animal, ~500 triangles each). Each animal gets its own skeleton and
 * mixer, plays the clip at a rate that follows how fast it is actually
 * travelling, and banks into turns — the same read the resident fish get from
 * their shader wave, but from the models' own bones.
 *
 * Assets: public/models/{whale,shark,manta}.glb
 * Source: https://poly.pizza/bundle/Animated-Fish-Bundle-ZkGbjS8m8g (Quaternius, CC0)
 */

const MODEL_FILE: Record<MegafaunaKind, string> = {
  whale: 'models/whale.glb',
  shark: 'models/shark.glb',
  manta: 'models/manta.glb',
};

/** How the clip is paced, and how hard the body rolls, per species. */
const TUNING: Record<MegafaunaKind, { swimRate: number; roll: number; cruise: number }> = {
  whale: { swimRate: 0.55, roll: 0.045, cruise: 5.2 },
  shark: { swimRate: 1.2, roll: 0.06, cruise: 8.5 },
  manta: { swimRate: 0.7, roll: 0.035, cruise: 4.6 },
};

interface Asset {
  scene: Object3D;
  clip: AnimationClip | null;
  /** Body extent along the model's own Z (nose at +Z, tail at -Z). */
  length: number;
  /** Wingtip-to-wingtip extent: the dimension that reads as size for a ray. */
  span: number;
  center: Vector3;
}

interface Actor {
  m: Megafauna;
  root: Group;
  /** Roll and bob only: heading lives on `root`, the pose on `tilt`. */
  tilt: Group;
  mixer: AnimationMixer | null;
  mats: MeshStandardMaterial[];
  lastHeading: number;
  bank: number;
}

export class MegafaunaRenderer {
  readonly group = new Group();
  private readonly actors: Actor[] = [];
  private readonly built = new Set<Megafauna>();
  private readonly assets = new Map<MegafaunaKind, Asset>();
  private readonly loader = new GLTFLoader();

  constructor() {
    for (const kind of Object.keys(MODEL_FILE) as MegafaunaKind[]) void this.load(kind);
  }

  private async load(kind: MegafaunaKind): Promise<void> {
    const url = `${import.meta.env.BASE_URL}${MODEL_FILE[kind]}`;
    try {
      const gltf = await this.loader.loadAsync(url);
      const scene = gltf.scene;
      // Bind-pose bounds: enough to size and centre the animal on its swim point.
      const box = new Box3().setFromObject(scene);
      const size = box.getSize(new Vector3());
      this.assets.set(kind, {
        scene,
        clip: gltf.animations[0] ?? null,
        length: Math.max(size.z, 0.001),
        span: Math.max(size.x, size.z, 0.001),
        center: box.getCenter(new Vector3()),
      });
    } catch (err) {
      console.error('[fishslop] E_MEGAFAUNA_MODEL', kind, url, (err as Error).message);
    }
  }

  /** Deep water swallows red first: keep a hint of colour, then let the body glow. */
  private tuneMaterial(source: MeshStandardMaterial): MeshStandardMaterial {
    const mat = source.clone();
    mat.roughness = 0.58;
    mat.metalness = 0.05;
    mat.emissive.copy(mat.color);
    mat.emissiveIntensity = 0.05;
    const l = mat.color.r * 0.3 + mat.color.g * 0.5 + mat.color.b * 0.2;
    // Pale bellies would read as a lamp in the abyss; hold them just below white.
    if (l > 0.7) mat.color.multiplyScalar(0.72);
    return mat;
  }

  private build(m: Megafauna, asset: Asset): Actor {
    const root = new Group();
    const tilt = new Group();
    root.add(tilt);

    // SkeletonUtils.clone keeps each animal's bones and skin weights its own.
    const model = cloneSkinned(asset.scene);
    // A whale and a shark are sized by their length; a manta by its wingspan, which is the
    // dimension that tells you how big the ray is.
    const measured = m.kind === 'manta' ? asset.span : asset.length;
    const k = m.size / measured;
    model.scale.setScalar(k);
    model.position.copy(asset.center).multiplyScalar(-k);

    // The GLBs swim nose-first along +Z; the world's forward is -Z.
    const facing = new Group();
    facing.rotation.y = Math.PI;
    facing.add(model);
    tilt.add(facing);

    const mats: MeshStandardMaterial[] = [];
    model.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      const source = mesh.material as MeshStandardMaterial | MeshStandardMaterial[];
      if (Array.isArray(source)) {
        mesh.material = source.map((s) => {
          const t = this.tuneMaterial(s);
          mats.push(t);
          return t;
        });
      } else if (source && 'color' in source) {
        const tuned = this.tuneMaterial(source);
        mesh.material = tuned;
        mats.push(tuned);
      }
    });

    let mixer: AnimationMixer | null = null;
    if (asset.clip) {
      mixer = new AnimationMixer(model);
      const action = mixer.clipAction(asset.clip);
      action.play();
      // Spread the pod out in time so two whales never swim in lockstep.
      action.time = (m.phase / (Math.PI * 2)) * asset.clip.duration;
      mixer.update(0);
    }

    root.position.copy(m.pos);
    this.group.add(root);
    return { m, root, tilt, mixer, mats, lastHeading: m.heading, bank: 0 };
  }

  update(sim: Sim, time: number, depth: number, camera: { x: number; y: number; z: number }, dt: number): void {
    for (const m of sim.megafauna) {
      if (this.built.has(m)) continue;
      const asset = this.assets.get(m.kind);
      if (!asset) continue;
      this.built.add(m);
      this.actors.push(this.build(m, asset));
    }

    const glow = 0.05 + depth * 0.55;
    for (const a of this.actors) {
      const m = a.m;
      a.root.position.copy(m.pos);
      // If a giant drifts right onto the lens, skip it rather than filling the screen with skin.
      // Small animals stay visible much closer: a shark alongside the view is worth seeing.
      const dx = m.pos.x - camera.x;
      const dy = m.pos.y - camera.y;
      const dz = m.pos.z - camera.z;
      a.root.visible = dx * dx + dy * dy + dz * dz > Math.max(64, m.size * m.size * 0.55);
      a.root.rotation.y = m.heading;

      // Bank into turns the way the resident fish do, and add the slow body bob.
      const tuning = TUNING[m.kind];
      let turn = m.heading - a.lastHeading;
      while (turn > Math.PI) turn -= Math.PI * 2;
      while (turn < -Math.PI) turn += Math.PI * 2;
      a.lastHeading = m.heading;
      const target = Math.max(-0.5, Math.min(0.5, -turn / Math.max(dt, 1e-3) * 0.22));
      a.bank += (target - a.bank) * Math.min(1, dt * 3);
      a.tilt.rotation.z = a.bank + Math.sin(time * 0.4 + m.phase) * tuning.roll;
      a.tilt.rotation.x = Math.sin(time * 0.33 + m.phase * 1.7) * 0.035;

      // Bones carry the swim: pace the clip by real speed so a glide stays slow.
      if (a.mixer) {
        const speed = m.vel.length();
        const rate = tuning.swimRate * (0.62 + 0.5 * Math.min(1.4, speed / tuning.cruise));
        a.mixer.update(dt * rate);
      }

      // Sheet glow: keeps a whale readable far below the last sunlight.
      for (const mat of a.mats) mat.emissiveIntensity = glow;
    }
  }
}

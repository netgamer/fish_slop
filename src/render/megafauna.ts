import {
  Box3, Group, Matrix4, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Object3D, Vector3,
  type BufferGeometry, type IUniform, type Material,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Megafauna, MegafaunaKind, Sim } from '../core/sim';
import { megaBody } from '../core/sim';

/**
 * Whale, shark and manta are real assets: a scanned-sculpt humpback and great
 * white from Grab3D, and an authored giant manta from Innerscene, all CC0. They
 * are smooth, textured meshes of ~56k-121k triangles, so from a few metres away
 * the skin reads as skin — throat grooves, barnacle scars, gill slits, the manta's
 * white shoulder patches — instead of flat low-poly facets.
 *
 * None of them ships a rig, so the swim is a vertex wave patched onto the
 * material: the head stays put, the wave grows toward the tail (whale, shark) or
 * out to the wingtips (manta), and its speed follows how fast the animal is
 * actually travelling. Every animal still gets its own material clones, so two
 * whales never share a phase.
 *
 * Assets: public/models/{whale,shark,manta}.glb
 * Whale, shark: Grab3D, CC0 1.0 — https://grab3d.com/models/animals/humpback-whale/
 *                                            https://grab3d.com/models/animals/great-white-shark/
 * Manta: Innerscene 3D Parts Library, CC0 1.0 — https://www.innerscene.com/tools/library/3d-parts/giant-manta-ray-006f87da
 */

const MODEL_FILE: Record<MegafaunaKind, string> = {
  whale: 'models/whale.glb',
  shark: 'models/shark.glb',
  manta: 'models/manta.glb',
};

interface Tuning {
  /** Swim-wave phase per second at cruising speed. */
  beat: number;
  /** Phase the wave covers from head to tail, in radians. */
  wave: number;
  /** Moving amplitude: fraction of body length (whale, shark) or half-span (manta). */
  amp: number;
  /** How hard the body rolls into a turn. */
  roll: number;
  /** Speed that counts as cruising, m/s. */
  cruise: number;
}

const TUNING: Record<MegafaunaKind, Tuning> = {
  whale: { beat: 1.35, wave: 4.6, amp: 0.072, roll: 0.03, cruise: 5.2 },
  shark: { beat: 2.9, wave: 5.6, amp: 0.05, roll: 0.06, cruise: 8.5 },
  manta: { beat: 1.5, wave: 4.2, amp: 0.17, roll: 0.035, cruise: 4.6 },
};

/** Nose-first along +Z once loaded; the world's forward is -Z. */
const FACING_Y = Math.PI;

interface Asset {
  /** Flat group of meshes, transforms baked, nose at +Z, model space untouched. */
  scene: Object3D;
  /** Body length along Z, in model units. */
  length: number;
  /** Wingspan along X. */
  span: number;
  /** Bounds centre, subtracted when an animal is scaled into place. */
  center: Vector3;
  /** Nose position along Z, for the swim wave. */
  noseZ: number;
  /** Half wingspan, for the manta's flap. */
  halfSpan: number;
}

interface SwimUniforms {
  uSwim: IUniform<number>;
  uAmp: IUniform<number>;
  uWave: IUniform<number>;
  uExtent: IUniform<number>;
  uOrigin: IUniform<number>;
  uRim: IUniform<number>;
  uRimColor: IUniform<Vector3>;
}

interface Actor {
  m: Megafauna;
  root: Group;
  /** Roll and bob only: heading lives on `root`, the pose on `tilt`. */
  tilt: Group;
  mats: MeshStandardMaterial[];
  swim: SwimUniforms;
  /** Phase accumulator: advanced by the beat and the animal's real speed. */
  phase: number;
  lastHeading: number;
  bank: number;
}

const FISH_SWIM = /* glsl */ `
  float s = clamp((uOrigin - position.z) / uExtent, 0.0, 1.0);
  float w = pow(s, 1.7);
  float ph = uSwim - s * uWave;
  transformed.x += sin(ph) * uAmp * w;
  transformed.y += sin(ph * 0.85 + 1.1) * uAmp * 0.16 * w;
`;

/**
 * A whale beats its tail up and down, not side to side. The head is pinned and
 * the stroke grows toward the flukes, so the rear body and tail heave through
 * the water while the nose holds its line; a touch of fore-aft sweep keeps the
 * flukes from reading as a flat paddle.
 */
const WHALE_SWIM = /* glsl */ `
  float s = clamp((uOrigin - position.z) / uExtent, 0.0, 1.0);
  float w = pow(s, 1.5);
  float ph = uSwim - s * uWave;
  transformed.y += sin(ph) * uAmp * w;
  transformed.z += cos(ph) * uAmp * 0.2 * w;
`;

const MANTA_SWIM = /* glsl */ `
  float s = clamp(abs(position.x) / uExtent, 0.0, 1.0);
  float w = pow(s, 1.5);
  float ph = uSwim - s * uWave;
  // Both wings beat together, the tips travelling furthest.
  transformed.y += sin(ph) * uAmp * w;
  transformed.z += sin(ph * 0.5) * uAmp * 0.06 * w;
`;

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
      const scene = bake(gltf.scene, kind === 'manta' ? -Math.PI / 2 : 0);
      const box = new Box3().setFromObject(scene);
      const size = box.getSize(new Vector3());
      const length = Math.max(size.z, 0.001);
      const span = Math.max(size.x, 0.001);
      this.assets.set(kind, {
        scene,
        length,
        span,
        center: box.getCenter(new Vector3()),
        noseZ: box.max.z,
        halfSpan: Math.max(size.x, size.z) * 0.5,
      });
    } catch (err) {
      console.error('[fishslop] E_MEGAFAUNA_MODEL', kind, url, (err as Error).message);
    }
  }

  /** Deep water swallows red first: keep a hint of colour, then let the body glow. */
  private tuneMaterial(source: MeshStandardMaterial): MeshStandardMaterial {
    const mat = source.clone() as MeshStandardMaterial;
    mat.roughness = 0.52;
    mat.metalness = 0.04;
    if (mat instanceof MeshPhysicalMaterial) {
      mat.specularIntensity = 0.25;
      mat.clearcoat = 0;
    }
    // The skin is lit by the sub's lamp and the surface glow, so a little
    // self-illumination from the albedo keeps the pattern readable in the abyss.
    mat.emissive.setRGB(1, 1, 1);
    mat.emissiveMap = mat.map ?? null;
    mat.emissiveIntensity = 0.05;
    mat.side = source.side;
    return mat;
  }

  private patchSwim(
    mat: MeshStandardMaterial, kind: MegafaunaKind, swim: SwimUniforms, asset: Asset,
  ): void {
    const manta = kind === 'manta';
    const swimCode = manta ? MANTA_SWIM : kind === 'whale' ? WHALE_SWIM : FISH_SWIM;
    swim.uAmp.value = manta ? asset.halfSpan * TUNING.manta.amp : asset.length * TUNING[kind].amp;
    swim.uWave.value = TUNING[kind].wave;
    swim.uExtent.value = manta ? asset.halfSpan : asset.length;
    swim.uOrigin.value = asset.noseZ;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uSwim = swim.uSwim;
      shader.uniforms.uAmp = swim.uAmp;
      shader.uniforms.uWave = swim.uWave;
      shader.uniforms.uExtent = swim.uExtent;
      shader.uniforms.uOrigin = swim.uOrigin;
      shader.uniforms.uRim = swim.uRim;
      shader.uniforms.uRimColor = swim.uRimColor;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform float uSwim;\nuniform float uAmp;\nuniform float uWave;\nuniform float uExtent;\nuniform float uOrigin;',
        )
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${swimCode}`);
      // A grazing edge light: in the abyss the lamp only paints the side it faces, so the
      // silhouette is what sells the shape. Tinted water-blue so it reads as scattered light.
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform float uRim;\nuniform vec3 uRimColor;',
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>\nfloat rimEdge = pow(1.0 - clamp(abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0), 2.5);\ntotalEmissiveRadiance += uRimColor * (rimEdge * uRim);`,
        );
    };
    mat.customProgramCacheKey = () => `mega-swim-${kind}`;
  }

  private build(m: Megafauna, asset: Asset): Actor {
    const root = new Group();
    const tilt = new Group();
    root.add(tilt);

    const model = asset.scene.clone(true);
    // A whale and a shark are sized by their length; a manta by its wingspan, which is the
    // dimension that tells you how big the ray is.
    const measured = m.kind === 'manta' ? asset.span : asset.length;
    const k = m.size / measured;
    model.scale.setScalar(k);
    model.position.copy(asset.center).multiplyScalar(-k);

    const facing = new Group();
    facing.rotation.y = FACING_Y;
    facing.add(model);
    tilt.add(facing);

    const swim: SwimUniforms = {
      uSwim: { value: m.phase },
      uAmp: { value: 1 },
      uWave: { value: 1 },
      uExtent: { value: 1 },
      uOrigin: { value: 0 },
      uRim: { value: 0.05 },
      uRimColor: { value: new Vector3(0.42, 0.72, 0.86) },
    };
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
          this.patchSwim(t, m.kind, swim, asset);
          mats.push(t);
          return t;
        });
      } else if (source && 'color' in source) {
        const tuned = this.tuneMaterial(source);
        this.patchSwim(tuned, m.kind, swim, asset);
        mesh.material = tuned;
        mats.push(tuned);
      }
    });

    root.position.copy(m.pos);
    this.group.add(root);
    return { m, root, tilt, mats, swim, phase: m.phase, lastHeading: m.heading, bank: 0 };
  }

  update(sim: Sim, time: number, depth: number, camera: { x: number; y: number; z: number }, dt: number): void {
    for (const m of sim.megafauna) {
      if (this.built.has(m)) continue;
      const asset = this.assets.get(m.kind);
      if (!asset) continue;
      this.built.add(m);
      this.actors.push(this.build(m, asset));
    }

    // Shallow water is lit by the sun; the abyss leans on the sub's lamp, so the
    // animals carry a little of their own light with them.
    const glow = Math.min(0.5, 0.08 + depth * 0.55);
    for (const a of this.actors) {
      const m = a.m;
      a.root.position.copy(m.pos);
      // If the camera ends up inside a giant's body, skip it rather than filling the
      // screen with skin. Otherwise it stays on screen right up to the hull: the sub is
      // what bounces off these animals now, so the animal has to be there to bounce off.
      const body = megaBody(m);
      const skin = Math.max(body.wide, body.tall) + 2;
      const dx = m.pos.x - camera.x;
      const dy = m.pos.y - camera.y;
      const dz = m.pos.z - camera.z;
      a.root.visible = dx * dx + dy * dy + dz * dz > skin * skin;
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

      // The wave carries the swim: pace it by real speed so a glide stays slow.
      const speed = m.vel.length();
      const rate = tuning.beat * (0.62 + 0.5 * Math.min(1.4, speed / tuning.cruise));
      a.phase += dt * rate;
      a.swim.uSwim.value = a.phase;

      // A whale's whole body pitches with the beat, the way a diving humpback rocks
      // nose-up on the upstroke; the smaller animals just drift.
      a.tilt.rotation.x = m.kind === 'whale'
        ? Math.sin(a.phase) * 0.04
        : Math.sin(time * 0.33 + m.phase * 1.7) * 0.035;

      for (const mat of a.mats) mat.emissiveIntensity = glow;
      a.swim.uRim.value = Math.min(0.5, 0.045 + depth * 0.55);
    }
  }
}

/**
 * Bakes each node's transform into its geometry and returns one flat group, so
 * every mesh shares a single model space the swim shader can work in. Geometries
 * that share a material are merged, which turns the manta's fourteen little
 * pieces (mouth, eyes, gills, skin) into four draw calls. The manta arrives with
 * its nose down +X and each part on its own node scale; rotating it a quarter
 * turn puts every animal nose-first along +Z.
 */
function bake(scene: Object3D, rotateY: number): Object3D {
  scene.updateMatrixWorld(true);
  const flat = new Group();
  const rot = new Matrix4().makeRotationY(rotateY);
  const byMaterial = new Map<Material, BufferGeometry[]>();
  scene.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry.clone();
    geometry.applyMatrix4(new Matrix4().multiplyMatrices(rot, mesh.matrixWorld));
    geometry.computeBoundingSphere();
    const material = mesh.material as Material;
    const list = byMaterial.get(material);
    if (list) list.push(geometry);
    else byMaterial.set(material, [geometry]);
  });
  for (const [material, list] of byMaterial) {
    const merged = list.length > 1 ? mergeGeometries(list, false) : null;
    if (merged) {
      flat.add(new Mesh(merged, material));
    } else {
      for (const geometry of list) flat.add(new Mesh(geometry, material));
    }
  }
  return flat;
}

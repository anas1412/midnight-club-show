// How the house is lit: by its light fittings, each a real thing in a room, and nothing else.
//
// - Every light belongs to a fitting that makes it: the cinema's floor lamps, sconces and chandelier
//   (lamp.ts, sconce.ts), the hall's paper lantern (hall.ts), the screen (screen.ts). A fitting's
//   light leaves by its openings: a shaded bulb gives a cone out of each open end of its shade, never
//   a bare point beside a wall or ceiling (seen, Phase 0: a bare bulb 0.2 m off the wallpaper burnt it
//   white). A paper lantern, which glows all round, is a point.
// - Physical: Babylon's default falloff (inverse square), intensities in candela, set from the bulb.
//   How bright a light is depends only on its switch (the house lights dim for the film), never on
//   where the camera is.
// - Each room's light stays in it. The floor lamps' pools cast shadows, and so keep to the cinema.
//   Every other bulb is in its room's ClusteredLightContainer (Babylon's clustered lighting: any
//   number of lights for the cost of about one in each material), which cannot cast shadows, so the
//   other room's meshes are excluded from it (excludeRoom()): no light through floors or walls.
// - Soft light between surfaces is the house's own bounce (bounce.ts), captured from these lights.
//
// - The street (exterior.ts) is lit by the same rules, as a third place: the moon over it, and its lamps
//   (the porch lamp, the gas lamp on the pavement) in its own ClusteredLightContainer. The walls
//   between keep each side's light to it: street meshes are excluded from the house's lights, and the
//   house's meshes from the street's.
import { ClusteredLightContainer, ShadowGenerator, SpotLight, Vector3, type AbstractMesh, type Light, type Scene } from '@babylonjs/core';
import { LAYOUT, UP } from '../../src/world/layout';
import { lin } from '../render/materials';
import type { RoomName } from './bounce';

/** A warm filament's colour. */
export const AMBER = 0xffb868;


export interface HouseLights {
  /** The floor lamps' pools of light, out of the bottom of their shades: lampA then lampB of the layout. */
  lamps: SpotLight[];
  /** Each pool's shadows. */
  shadows: ShadowGenerator[];
  /** Each room's shadowless bulbs (see the top), and the street's lamps. Fittings add theirs as they are built. */
  clusters: Record<RoomName, ClusteredLightContainer>;
  /**
   * Each room's lights that cast no shadow, kept to it by excludeRoom(): its cluster, and any light
   * the cluster cannot hold (the screen's area light, the moon), which its fitting adds here.
   */
  shadowless: Record<RoomName, Light[]>;
  /** Keeps a room's shadowless light off `meshes`: they are in, or move into, another room. */
  excludeRoom(room: RoomName, meshes: AbstractMesh[]): void;
  /** Lets a room's shadowless light reach `meshes` again. */
  includeRoom(room: RoomName, meshes: AbstractMesh[]): void;
  /**
   * The floor lamps' pools into the cinema's cluster, for when nothing needs their shadows (every
   * room's light baked): two lights fewer in the shader of everything that moves about the house.
   */
  clusterLamps(): void;
  /** All of them, as the scene has them: the lamps' pools stop being lights of their own once in the cinema's cluster. */
  all: Light[];
}

/**
 * A floor lamp's pool: out of the open bottom of its shade, from the bulb (1.5 m up, in the cinema,
 * over the lamp's foot) down. The shade's lower rim, 0.32 m out and 0.13 m below the bulb, opens it
 * to about 135 degrees. Soft-edged whatever `exponent` says: PBR's physical falloff makes the cone a
 * smooth lobe, 1/100 of its middle at the cone's edge (Babylon 9.40, exponent unused).
 */
function lampPool(scene: Scene, name: string, x: number, z: number, shadowSize: number): { pool: SpotLight; shadow: ShadowGenerator } {
  const pool = new SpotLight(name, new Vector3(x, UP + 1.5, z), new Vector3(0, -1, 0), 2.35, 2, scene);
  pool.intensity = 0;
  pool.diffuse = lin(AMBER);
  pool.specular = lin(AMBER);
  const shadow = new ShadowGenerator(shadowSize, pool);
  shadow.usePercentageCloserFiltering = true;
  shadow.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
  shadow.bias = 0.001;
  shadow.normalBias = 0.03;
  pool.shadowMinZ = 0.2;
  pool.shadowMaxZ = 9;
  return { pool, shadow };
}

export function houseLights(scene: Scene, shadowSize: number): HouseLights {
  const made = ['lampA', 'lampB'].map((name) => {
    const at = LAYOUT.find((p) => p.prop === name)!;
    return lampPool(scene, name, at.x, at.z, shadowSize);
  });
  const clusters: Record<RoomName, ClusteredLightContainer> = {
    cinema: new ClusteredLightContainer('cinemaBulbs', [], scene),
    hall: new ClusteredLightContainer('hallBulbs', [], scene),
    street: new ClusteredLightContainer('streetLamps', [], scene),
  };
  for (const c of Object.values(clusters)) if (!c.isSupported) throw new Error('Clustered lighting is not supported on this device: the house cannot be lit');
  // The clusters last among the scene's lights. A mesh that moves about the house has its room's
  // cluster only, put back at the end of its lights as it changes room (world/index.ts enter()); its
  // lights are in the scene's order when Babylon lists them afresh. Clusters last in both: one order,
  // so one shader, whichever way its lights were last listed.
  scene.requireLightSorting = true;
  for (const c of Object.values(clusters)) c.renderPriority = -1;
  const lamps = made.map((m) => m.pool);
  const shadowless: Record<RoomName, Light[]> = { cinema: [clusters.cinema], hall: [clusters.hall], street: [clusters.street] };
  let clustered = false;
  return {
    lamps,
    shadows: made.map((m) => m.shadow),
    clusters,
    shadowless,
    excludeRoom(room, meshes) {
      for (const l of shadowless[room]) {
        const out = l.excludedMeshes;
        for (const m of meshes) if (!out.includes(m)) out.push(m);
      }
    },
    includeRoom(room, meshes) {
      for (const l of shadowless[room]) {
        const out = l.excludedMeshes;
        for (const m of meshes) { const i = out.indexOf(m); if (i >= 0) out.splice(i, 1); }
      }
    },
    clusterLamps() {
      for (const lamp of lamps) {
        lamp.shadowEnabled = false;
        clusters.cinema.addLight(lamp);
        // addLight() only warns when it refuses a light.
        if (!clusters.cinema.lights.includes(lamp)) throw new Error(`${lamp.name} cannot join the cinema's cluster`);
      }
      // In the cinema's light: the cluster is in its shadowless lights.
      clustered = true;
    },
    get all() { return [...(clustered ? [] : lamps), ...shadowless.cinema, ...shadowless.hall, ...shadowless.street]; },
  };
}

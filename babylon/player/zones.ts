// Where the player's guest can use something: the mirror, the props, the television, the front
// door, the seats. Each spot is a Havok trigger (a static PhysicsBody whose PhysicsShape has
// isTrigger set) sized from the game's reach for it, and the walker's feet are looked up among them
// once a frame.
//
// Why a query, and not trigger events: in Babylon 9.40 the character controller does not report
// triggers. Its own shape queries pass "should hit triggers" as false (characterController.js
// _castWithCollectors), its onTriggerCollisionObservable is told of contact impulses on dynamic
// bodies, not of triggers entered and left, and trigger tracking is a `//<todo updateTriggersSeen()`.
// So the walker asks Havok each frame: a point proximity query at the feet (HavokPlugin
// pointProximity, maxDistance 0: overlaps only) with shouldHitTriggers. When the controller reports
// triggers, only update() changes: the zones stay as they are.
//
// The query returns the closest hit only. So:
// - each kind of zone is its own collision filter group (colliders.ts FILTER), one query per kind,
//   and the house's colliders and the walker's capsule are in groups no zone query asks for;
// - within a kind, every zone the feet are in is found by asking again with the ones found taken
//   out of their group for the moment, then put back; they are ordered nearest first by their
//   middles, as nearestFreeSeat orders seats;
// - a zone that is closed (a seat somebody sits on) is out of its group until it opens again.
import {
  PhysicsBody, PhysicsMotionType, PhysicsShapeBox, PhysicsShapeCylinder, ProximityCastResult, Quaternion, TransformNode, Vector3,
  type HavokPlugin, type PhysicsShape, type Scene,
} from '@babylonjs/core';
import type { Seat } from '../../src/player/seats';
import { STAIRS, UP } from '../../src/world/layout';
import { FILTER } from '../colliders';
import type { PropName } from '../world/hall';
import type { PlayerBody } from './body';

/** What each kind of zone stands for. */
export interface ZoneValues { mirror: null; prop: PropName; tv: null; door: null; seat: Seat }
export type ZoneKind = keyof ZoneValues;

const GROUP: Record<ZoneKind, number> = { mirror: FILTER.MIRROR, prop: FILTER.PROP, tv: FILTER.TV, door: FILTER.DOOR, seat: FILTER.SEAT };

/**
 * How far above or below a floor the feet may be and still stand on it: half a step of the stairs
 * (each step rises UP / 2 / STAIRS.steps). Feet on the stairs are in no zone of either floor.
 */
export const ON_FLOOR = UP / 2 / STAIRS.steps / 2;

interface Zone<K extends ZoneKind = ZoneKind> {
  kind: K;
  value: ZoneValues[K];
  shape: PhysicsShape;
  /** The zone's middle on the floor, for ordering. */
  x: number; z: number;
  /** Whether it may be used now; a closed zone is out of its group. */
  open?: () => boolean;
  /** Its group, as last set: the kind's, or 0 while closed. */
  group: number;
}

export class Zones {
  private zones: Zone[] = [];
  /**
   * Each zone by its body: Babylon's pointProximity reports the body it found (result.body) and leaves
   * result.shape unset (measured, 9.40), so a lookup by shape found no zone and no prop answered E.
   */
  private byBody = new Map<PhysicsBody, Zone>();
  private found = new Map<ZoneKind, Zone[]>();
  private result = new ProximityCastResult();
  private point = new Vector3();
  private walkerShape: PhysicsShape | null = null;

  constructor(private scene: Scene, private body: PlayerBody) {}

  /**
   * A round zone on a floor: within `reach` of (x, z), with the feet within ON_FLOOR of `floor`.
   * `open`: whether it may be used right now (a seat: while nobody sits on it).
   */
  circle<K extends ZoneKind>(kind: K, value: ZoneValues[K], at: { x: number; z: number }, floor: number, reach: number, open?: () => boolean): void {
    const shape = new PhysicsShapeCylinder(new Vector3(0, -ON_FLOOR, 0), new Vector3(0, ON_FLOOR, 0), reach, this.scene);
    this.add(kind, value, shape, new Vector3(at.x, floor, at.z), open);
  }

  /** A box zone, axis-aligned: from `min` to `max`. */
  box<K extends ZoneKind>(kind: K, value: ZoneValues[K], min: Vector3, max: Vector3): void {
    const shape = new PhysicsShapeBox(Vector3.Zero(), Quaternion.Identity(), max.subtract(min), this.scene);
    this.add(kind, value, shape, min.add(max).scaleInPlace(0.5));
  }

  private add<K extends ZoneKind>(kind: K, value: ZoneValues[K], shape: PhysicsShape, at: Vector3, open?: () => boolean): void {
    const node = new TransformNode(`zone:${kind}`, this.scene);
    node.position.copyFrom(at);
    node.computeWorldMatrix(true);
    shape.isTrigger = true;
    // Its own group, colliding with nothing: only a query asking for the group finds it.
    shape.filterMembershipMask = GROUP[kind];
    shape.filterCollideMask = GROUP[kind];
    const body = new PhysicsBody(node, PhysicsMotionType.STATIC, false, this.scene);
    body.shape = shape;
    const zone: Zone<K> = { kind, value, shape, x: at.x, z: at.z, open, group: GROUP[kind] };
    this.zones.push(zone as unknown as Zone);
    this.byBody.set(body, zone as unknown as Zone);
  }

  /** The zones of `kind` the walker's feet were in at the last update(), nearest first. */
  inside<K extends ZoneKind>(kind: K): ZoneValues[K][] {
    return (this.found.get(kind) ?? []).map((z) => z.value as ZoneValues[K]);
  }

  /** Whether the walker's feet were in a zone of `kind` at the last update(). */
  in(kind: ZoneKind): boolean {
    return (this.found.get(kind)?.length ?? 0) > 0;
  }

  /** Once a frame, after the walker has moved: looks up which zones the feet are in. */
  update(): void {
    const plugin = this.scene.getPhysicsEngine()!.getPhysicsPlugin() as HavokPlugin;
    // The walker's capsule is a walker, never a zone. The mirror gives it a new capsule with each guest.
    const capsule = this.body.controller.shape;
    if (capsule !== this.walkerShape) {
      capsule.filterMembershipMask = FILTER.WALKER;
      capsule.filterCollideMask = FILTER.HOUSE | FILTER.WALKER;
      this.walkerShape = capsule;
    }
    // Closed zones out of their group, open ones in it.
    for (const z of this.zones) {
      const group = !z.open || z.open() ? GROUP[z.kind] : 0;
      if (group !== z.group) { z.shape.filterMembershipMask = group; z.group = group; }
    }
    const c = this.body.controller, p = c.getPosition();
    this.point.set(p.x, p.y - c.footOffset, p.z);
    this.found.clear();
    for (const kind of Object.keys(GROUP) as ZoneKind[]) {
      const group = GROUP[kind], hits: Zone[] = [];
      const query = { position: this.point, maxDistance: 0, collisionFilter: { membership: group, collideWith: group }, shouldHitTriggers: true };
      // Ask again with each zone found set aside, until none is left: every zone of the kind the feet are in.
      for (;;) {
        plugin.pointProximity(query, this.result);
        const zone = this.result.hasHit && this.result.body ? this.byBody.get(this.result.body) : undefined;
        if (!zone || hits.includes(zone)) break;
        hits.push(zone);
        zone.shape.filterMembershipMask = 0;
      }
      for (const z of hits) z.shape.filterMembershipMask = z.group;
      const { x, z } = this.point;
      hits.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
      this.found.set(kind, hits);
    }
  }
}

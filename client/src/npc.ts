import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { Animator } from './anims';
import { characterById, characterUrl, loadTemplate } from './characters';
import { QUAY_TOP, type Ferry } from './ferry';
import { HL, RAMP } from './ferry/ship';
import { Mode } from './player';
import { nameSprite } from './players';

/**
 * Non-player characters: people who stand in the world for everybody, the same on every client (no server
 * state), each with the name over their head like the other players (players.ts). Paolino waits in front of
 * the ferry, on the quay beside the bow ramp: he will give a mission later, so for now he only stands there
 * (the definition below is where the mission hook will hang: id, name, character, place).
 *
 * The place is given in the ferry's own frame (ferry/index.ts: x across, +x = port, z along, +z = bow), so
 * Paolino stays in front of the ramp wherever the berth is measured to: beside the ramp's path (clear of the
 * cars and people coming down it), a little beyond its tip, facing the people getting off.
 */
export interface NpcDef {
  id: string;
  name: string;
  /** a character of characters.ts */
  character: string;
  /** where they stand, in the ferry's frame (m) */
  shipX: number;
  shipZ: number;
  /** the point of the ferry's frame they look towards */
  lookX: number;
  lookZ: number;
}

export const PAOLINO: NpcDef = {
  id: 'paolino',
  name: 'Paolino',
  character: 'pescatore',                    // the fisherman: at home on the quay by the ferry
  shipX: RAMP.half + 2.4,                   // beside the ramp, clear of its path
  shipZ: HL + RAMP.len + 2.5,               // just beyond the ramp's tip, on the quay
  lookX: 0,                                 // towards the middle of the ramp, at the people getting off
  lookZ: HL + RAMP.len - 1,
};

export const NPCS: NpcDef[] = [PAOLINO];

/** where an NPC stands in the world, and the heading they face (the players' heading: forward is
 * (-sin h, -cos h), character.ts) */
export function npcSpot(def: NpcDef, ferry: Ferry): { x: number; y: number; z: number; heading: number } {
  const [x, z] = ferry.toWorld(def.shipX, def.shipZ);
  const [lx, lz] = ferry.toWorld(def.lookX, def.lookZ);
  return { x, y: QUAY_TOP, z, heading: Math.atan2(-(lx - x), -(lz - z)) };
}

class Npc {
  readonly root = new THREE.Group();
  private anim?: Animator;
  private readonly at: { x: number; y: number; z: number; heading: number };

  constructor(def: NpcDef, ferry: Ferry, groundAt: (x: number, z: number) => number) {
    this.at = npcSpot(def, ferry);
    const y = Math.max(this.at.y, groundAt(this.at.x, this.at.z));
    this.root.position.set(this.at.x, y, this.at.z);
    this.root.name = `npc:${def.id}`;
    const label = nameSprite(def.name);
    label.position.y = 2.05;                  // the other players' name height (players.ts)
    this.root.add(label);
    const c = characterById(def.character);
    loadTemplate(characterUrl(c.lite)).then((t) => {
      const model = cloneSkinned(t.scene);
      model.rotation.y = this.at.heading + Math.PI;   // glTF models face +z (character.ts)
      this.root.add(model);
      this.anim = new Animator(new THREE.AnimationMixer(model), t);
    }).catch((e) => console.warn('npc', def.id, e));
  }

  get spot() { return this.at; }

  update(dt: number, px: number, pz: number) {
    const d = Math.hypot(this.at.x - px, this.at.z - pz);
    this.root.visible = d < 400;
    if (this.root.visible && d < 160) this.anim?.update(dt, 0, Mode.Ground, 0);   // standing idle
  }
}

/** every NPC in the world (npc.ts): added to the scene once, updated every frame with the player's place */
export class Npcs {
  readonly group = new THREE.Group();
  private readonly list: Npc[];

  constructor(ferry: Ferry, groundAt: (x: number, z: number) => number) {
    this.list = NPCS.map((def) => new Npc(def, ferry, groundAt));
    for (const n of this.list) this.group.add(n.root);
  }

  /** where each NPC stands (for their colliders in main.ts) */
  spots() { return this.list.map((n) => n.spot); }

  update(dt: number, px: number, pz: number) {
    for (const n of this.list) n.update(dt, px, pz);
  }
}

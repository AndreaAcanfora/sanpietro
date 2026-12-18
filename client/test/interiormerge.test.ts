import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { mergeInterior } from '../src/models';

describe('mergeInterior', () => {
  it('merges a hidden room per kind of surface but leaves the parts the game uses by name', () => {
    const room = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0x885533, name: 'wood' });
    const wood2 = new THREE.MeshStandardMaterial({ color: 0x885533, name: 'wood' });
    for (let i = 0; i < 20; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), i % 2 ? wood : wood2); m.position.x = i; m.name = `A01_shelf${i}`; room.add(m); }
    const bar = new THREE.Mesh(new THREE.BoxGeometry(2, 0.1, 0.1), wood); bar.name = 'D02_bar'; room.add(bar);
    const bike = new THREE.Group(); bike.name = 'C03_volano'; bike.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), wood)); room.add(bike);
    room.visible = false;
    const removed = mergeInterior(room);
    expect(removed).toBe(19);                          // twenty shelves of one look: one mesh
    expect(room.visible).toBe(false);                  // as it was
    expect(room.getObjectByName('D02_bar')).toBe(bar);
    expect(room.getObjectByName('C03_volano')).toBe(bike);
    expect(bike.children.length).toBe(1);
    const meshes: THREE.Mesh[] = []; room.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    expect(meshes.length).toBe(3);
  });
});

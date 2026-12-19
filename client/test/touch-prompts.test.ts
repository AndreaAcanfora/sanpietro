import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { TOUCH_CONTROL_SELECTOR } from '../src/touch';

// Audit of every clickable prompt/pill/panel: a touch starting on any of these must keep
// the control (its click, or its scroll) instead of being claimed as joystick/camera ground,
// whose preventDefault kills the click (flamingo tablet bug, then the helicopter prompt).
describe('touch prompts audit', () => {
  it('excludes every prompt, objective pill and panel from joystick/camera ground', () => {
    for (const sel of [
      'button', 'a', 'input', 'textarea', 'select', 'label', 'summary', '[role="button"]',
      '#heli-prompt', '#flamingo-hud', '#m2-hud', '.fly-hud', '#interior-prompt', '#exercise-hud',
      '#nav-hud', '#pause', '#places', '#bigmap', '#minimap', '#chat-panel', '.fly-panel',
      '#editor-inventory', '#npc-panel', '#zm-panel', '#zm-shop', '#zm-over', '#bug-panel',
      '#start', '#loading', '#emote-menu', '#editor', '#brush', '#race-tools', '#race-lobby',
      '#race-results', '#race-news', '#whats-new', '#server-bar', '#ios-full', '#rotate',
    ]) expect(TOUCH_CONTROL_SELECTOR, sel).toContain(sel);
  });

  it('the helicopter prompt is a real button, like boat and SUP', () => {
    const heli = readFileSync(new URL('../src/helicopter.ts', import.meta.url), 'utf8');
    expect(heli).toContain("this.prompt = document.createElement('button')");
    expect(heli).toContain("this.prompt.id = 'heli-prompt'");
    // tappable only on touch near the pad; desktop keeps F and pointer-events none
    expect(heli).toContain("this.prompt.style.pointerEvents = tappable ? 'auto' : 'none'");
  });

  it('no other prompt is a plain div with a click handler', () => {
    // every `prompt.onclick` / pill click in the game sits on a <button> or on an
    // element named in TOUCH_CONTROL_SELECTOR above
    for (const f of ['boat.ts', 'sup.ts', 'mission.ts', 'flamingo.ts', 'zombies/mode.ts']) {
      const src = readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
      expect(src, f).toMatch(/prompt = document\.createElement\('button'\)/);
    }
  });
});

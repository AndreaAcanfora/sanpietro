import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';

// The grey band under the loading screen: on iOS, rotating the phone (or the browser chrome
// collapsing) during loading can leave the layout viewport shorter than the visual viewport, so
// position:fixed inset:0 layers stopped short of the bottom edge and the page background showed
// below the loading image. The inline script in index.html keeps --app-w/--app-h at the larger of
// the two viewports from the first paint; style.css sizes the full-screen layers with them.
// These tests run that exact inline script against fake viewports.

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');

type Handler = () => void;

function runInlineScript(init: {
  innerWidth: number;
  innerHeight: number;
  visual?: { width: number; height: number; offsetLeft?: number; offsetTop?: number };
}) {
  const match = html.match(/<script>([\s\S]*?--app-h[\s\S]*?)<\/script>/);
  if (!match) throw new Error('viewport sync script not found in index.html');

  const vars = new Map<string, string>();
  const listeners = new Map<string, Handler[]>();
  const visualListeners = new Map<string, Handler[]>();
  const timers: { ms: number; fn: Handler }[] = [];
  const on = (map: Map<string, Handler[]>) => (name: string, fn: Handler) => {
    map.set(name, [...(map.get(name) ?? []), fn]);
  };
  const visualViewport = init.visual
    ? { offsetLeft: 0, offsetTop: 0, ...init.visual, addEventListener: on(visualListeners) }
    : undefined;
  const window = { innerWidth: init.innerWidth, innerHeight: init.innerHeight, visualViewport };
  const document = {
    documentElement: { style: { setProperty: (k: string, v: string) => vars.set(k, v) } },
  };
  const setTimeoutFake = (fn: Handler, ms: number) => { timers.push({ ms, fn }); return timers.length; };

  new Function('window', 'document', 'addEventListener', 'setTimeout', match[1])(
    window, document, on(listeners), setTimeoutFake,
  );

  const fire = (map: Map<string, Handler[]>, name: string) => (map.get(name) ?? []).forEach((fn) => fn());
  return {
    vars,
    window,
    visualViewport,
    timers,
    resize: () => fire(listeners, 'resize'),
    rotate: () => fire(listeners, 'orientationchange'),
    visualResize: () => fire(visualListeners, 'resize'),
    runTimers: () => { const pending = timers.splice(0); pending.forEach((t) => t.fn()); },
  };
}

describe('viewport sync (grey band under the loading screen)', () => {
  it('covers the visual viewport when the layout viewport lags behind after rotation', () => {
    // landscape phone: layout height still 320 (browser chrome), visual height already 390
    const app = runInlineScript({
      innerWidth: 844, innerHeight: 320,
      visual: { width: 844, height: 390 },
    });
    expect(app.vars.get('--app-w')).toBe('844px');
    expect(app.vars.get('--app-h')).toBe('390px');   // not 320: no band below the loading image
  });

  it('does not shrink when the on-screen keyboard shrinks only the visual viewport', () => {
    const app = runInlineScript({
      innerWidth: 844, innerHeight: 390,
      visual: { width: 844, height: 390 },
    });
    app.visualViewport!.height = 190;                // keyboard opens over the name field
    app.visualResize();
    expect(app.vars.get('--app-h')).toBe('390px');
    app.visualViewport!.height = 390;                // keyboard closes again
    app.visualResize();
    expect(app.vars.get('--app-h')).toBe('390px');
  });

  it('re-checks after a rotation until iOS reports the new size', () => {
    const app = runInlineScript({
      innerWidth: 390, innerHeight: 844,             // portrait
      visual: { width: 390, height: 844 },
    });
    app.rotate();                                    // turned landscape, sizes not yet updated
    expect(app.timers.map((t) => t.ms)).toEqual([50, 150, 300, 600, 1000]);
    app.window.innerWidth = 844;                     // iOS catches up a moment later
    app.window.innerHeight = 390;
    app.visualViewport!.width = 844;
    app.visualViewport!.height = 390;
    app.runTimers();
    expect(app.vars.get('--app-w')).toBe('844px');
    expect(app.vars.get('--app-h')).toBe('390px');
  });

  it('falls back to innerWidth/innerHeight without visualViewport (desktop)', () => {
    const app = runInlineScript({ innerWidth: 1512, innerHeight: 982 });
    expect(app.vars.get('--app-w')).toBe('1512px');
    expect(app.vars.get('--app-h')).toBe('982px');
    app.window.innerWidth = 1200;
    app.window.innerHeight = 800;
    app.resize();
    expect(app.vars.get('--app-w')).toBe('1200px');
    expect(app.vars.get('--app-h')).toBe('800px');
  });

  it('style.css sizes the loading screen and canvas with the synced vars, on a dark background', () => {
    expect(css).not.toContain('#9fb8cc');            // the old grey-blue page background
    expect(css).toMatch(/html, body \{[^}]*background: #0a1928/);
    expect(css).toMatch(/html, body \{[^}]*height: var\(--app-h, 100dvh\)/);
    const layers = css.match(/#view, #loading[^{]*\{([^}]*)\}/);
    expect(layers).not.toBeNull();
    expect(layers![1]).toContain('width: var(--app-w, 100%)');
    expect(layers![1]).toContain('height: var(--app-h, 100%)');
    // the sync runs before the stylesheet/main module, so the first paint is already covered
    expect(html.indexOf('--app-h')).toBeLessThan(html.indexOf('src/style.css'));
    expect(html.indexOf('--app-h')).toBeLessThan(html.indexOf('src/main.ts'));
  });
});

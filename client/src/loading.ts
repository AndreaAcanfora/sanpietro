/**
 * Loading screen: full-screen artwork in random order (the first one is picked by an inline script in index.html,
 * so it shows before the game code loads), changing every EVERY ms with a cross-fade and a slow zoom and drift
 * (CSS "Ken Burns"); "Caricamento…" with the current step at the bottom. Add images to IMAGES (and index.html).
 */
import { worldUrl } from './version';

// Posters 5-8 (Danilo's sunset series, signed CF) are committed base64-encoded like the boats and the
// editor atlas, and decoded to plain .jpg by the loading-posters plugin in vite.config.ts, so the
// rotation below only ever asks for .jpg files.
export const IMAGES = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `loading/sanpietro-${n}.jpg`);
const EVERY = 6000;   // ms per image

export function loadingScreen() {
  const box = document.getElementById('loading')!;
  const step = document.getElementById('loading-step')!;
  // random order, starting after the image already on screen
  const first = (box.querySelector('img') as HTMLImageElement | null)?.getAttribute('src')?.replace('./', '') ?? '';
  const order = IMAGES.filter((x) => x !== first).sort(() => Math.random() - 0.5);
  let i = -1;
  const timer = order.length ? setInterval(() => {
    i = (i + 1) % order.length;
    if (i === 0 && order.length > 2) order.sort(() => Math.random() - 0.5);
    const img = document.createElement('img');
    img.className = `kb${Math.floor(Math.random() * 4)}`;
    img.src = worldUrl(`${import.meta.env.BASE_URL}${order[i]}`);
    img.onload = () => {
      box.insertBefore(img, box.querySelector('.bottom'));
      requestAnimationFrame(() => img.classList.add('shown'));
      const old = box.querySelectorAll('img');
      if (old.length > 2) old[0].remove();
    };
  }, EVERY) : 0;
  return {
    step(text: string) { step.textContent = text; },
    done() {
      clearInterval(timer);
      box.classList.add('gone');
      setTimeout(() => box.remove(), 900);
    },
  };
}

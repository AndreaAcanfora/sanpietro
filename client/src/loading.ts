/**
 * Loading screen: full-screen artwork (more images alternate with a cross-fade), "Caricamento…" with the current
 * step at the bottom, until the world around the start point is ready. Add images to IMAGES (client/public/loading/).
 */
const IMAGES = ['loading/sanpietro-1.jpg'];
const EVERY = 7000;   // ms per image

export function loadingScreen() {
  const box = document.getElementById('loading')!;
  const step = document.getElementById('loading-step')!;
  let i = 0;
  const timer = IMAGES.length > 1 ? setInterval(() => {
    i = (i + 1) % IMAGES.length;
    const img = document.createElement('img');
    img.src = `${import.meta.env.BASE_URL}${IMAGES[i]}`;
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

/**
 * The pause menu's tabs (index.html #pause): one topic at a time instead of the old single column
 * that held the server, the graphics and every key at once. The panels keep the elements main.ts
 * already wires (server, social, pad settings), so this module only decides which one is shown and
 * marks the body while the menu is open, which is how the HUD and the minimap step aside for it.
 */
export const PAUSE_TABS = ['game', 'race', 'keys', 'pad', 'audio', 'graphics', 'server', 'updates'] as const;
export type PauseTab = (typeof PAUSE_TABS)[number];

export function isPauseTab(value: string | null | undefined): value is PauseTab {
  return (PAUSE_TABS as readonly string[]).includes(value ?? '');
}

/** The tab an arrow key lands on, wrapping at both ends so the row can be walked with one key. */
export function nextPauseTab(current: PauseTab, delta: number, visible: readonly PauseTab[] = PAUSE_TABS): PauseTab {
  const tabs = visible.length ? visible : PAUSE_TABS;
  const i = tabs.indexOf(current);
  return tabs[(i + delta + tabs.length) % tabs.length];
}

export interface PauseMenu {
  show(tab: PauseTab): void;
  current(): PauseTab;
  /** a tab that only exists sometimes (Gara, while a race is on; Aggiornamenti, desktop
   *  only): hidden, it is skipped by the arrow keys, and hiding the tab being shown
   *  lands back on Partita */
  setVisible(tab: PauseTab, visible: boolean): void;
}

/**
 * Wire the tab buttons to their panels inside the pause card. The chosen tab is remembered while
 * the game runs, so reopening the menu lands where the player left it.
 */
export function setupPauseMenu(root: HTMLElement): PauseMenu {
  const buttons = [...root.querySelectorAll<HTMLButtonElement>('[data-pause-tab]')];
  const panels = [...root.querySelectorAll<HTMLElement>('[data-pause-panel]')];
  let current: PauseTab = 'game';

  const visibleTabs = () => PAUSE_TABS.filter((t) => !buttons.find((b) => b.dataset.pauseTab === t)?.hidden);
  const show = (tab: PauseTab) => {
    current = tab;
    for (const b of buttons) {
      const on = b.dataset.pauseTab === tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    }
    for (const p of panels) p.hidden = p.dataset.pausePanel !== tab;
  };

  for (const b of buttons) {
    b.addEventListener('click', () => {
      if (isPauseTab(b.dataset.pauseTab)) show(b.dataset.pauseTab);
    });
  }
  // The game tab's shortcut cards jump straight to their topic.
  for (const card of root.querySelectorAll<HTMLElement>('[data-pause-goto]')) {
    card.addEventListener('click', () => {
      if (isPauseTab(card.dataset.pauseGoto)) show(card.dataset.pauseGoto);
    });
  }
  // Arrow keys walk the tab row, as a tablist should; they only act while focus is on a tab, so
  // they never steal a key from the game or from a text field inside a panel.
  root.querySelector('[role="tablist"]')?.addEventListener('keydown', (e) => {
    const key = (e as KeyboardEvent).key;
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return;
    e.preventDefault();
    const visible = visibleTabs();
    const tab = key === 'Home' ? visible[0]
      : key === 'End' ? visible[visible.length - 1]
      : nextPauseTab(current, key === 'ArrowRight' ? 1 : -1, visible);
    show(tab);
    buttons.find((b) => b.dataset.pauseTab === tab)?.focus();
  });

  // The menu is opened and closed from several places in main.ts by flipping `hidden`, so watch
  // that one flag instead of asking every caller to also hide the minimap and the rest of the HUD.
  const syncOpenClass = () => document.body.classList.toggle('pause-open', !root.hidden);
  syncOpenClass();
  if (typeof MutationObserver !== 'undefined') {
    new MutationObserver(syncOpenClass).observe(root, { attributes: true, attributeFilter: ['hidden'] });
  }

  const setVisible = (tab: PauseTab, visible: boolean) => {
    const b = buttons.find((x) => x.dataset.pauseTab === tab);
    if (b) b.hidden = !visible;
    if (!visible && current === tab) show('game');
  };

  show(current);
  return { show, current: () => current, setVisible };
}

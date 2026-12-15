/**
 * The horde's house rules (Andrea): while the zombie mission is on there are no NPCs in town,
 * and the player cannot use free-fly or peaceful mode. Kept apart from main.ts/mode.ts so the
 * transitions can be tested without a page: entering remembers the peaceful preference (the
 * saved one is not touched), leaving gives it back.
 */
export const FLY_REFUSED = '🧟 Durante gli zombie niente volo';
export const PEACE_REFUSED = '🧟 Durante gli zombie niente modalità pacifica';

export class ZombieRules {
  active = false;
  private savedPeaceful = false;

  /** the mission starts: peaceful is forced off for its duration, free-fly must land */
  enter(peaceful: boolean): { peaceful: false; land: true } | null {
    if (this.active) return null;
    this.active = true;
    this.savedPeaceful = peaceful;
    return { peaceful: false, land: true };
  }

  /** the mission is over (dead, escaped, failed to start): the preference comes back as it was */
  exit(): { peaceful: boolean } | null {
    if (!this.active) return null;
    this.active = false;
    return { peaceful: this.savedPeaceful };
  }

  /** free-fly may only be switched on outside the mission (switching it off is always fine) */
  canFly(): boolean { return !this.active; }

  /** peaceful may only be switched on outside the mission */
  canPeaceful(on: boolean): boolean { return !this.active || !on; }
}

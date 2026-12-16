import type { CharactersApi, HumanoidRig } from '../core/types';
import { buildFromLook, type HumanoidRigEx } from './humanoid';
import { createCharactersImpl, getNpcPositions } from './npcs';
import { lookById } from './styles';

export type { HumanoidRigEx };
/** Posiciones (x,z en metros) de tom, barbara, giuli (solo role 'npc', sin peatones). Vacío antes de init. */
export { getNpcPositions };

/** NPCs de la familia + peatones. */
export function createCharacters(): CharactersApi {
  return createCharactersImpl();
}

/**
 * Humanoide animado para un personaje de CHARACTERS (o genérico si el id no existe).
 * Pies en y=0, mira a -Z, anims idle/walk/run/jump/fall/wave. Llamar rig.setSpeed(m/s) al moverse y rig.update(dt) cada frame.
 */
export async function buildHumanoid(characterId: string): Promise<HumanoidRig> {
  return buildFromLook(lookById(characterId), { shadows: true });
}

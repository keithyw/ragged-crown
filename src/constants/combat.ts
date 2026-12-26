// The attack roll ([Combat 43], tools DATA-MODEL.md 29). Game only.

/** The dice everyone rolls, before skill and class. All are d6. */
export const BASE_ATTACK_DICE = 2
/** On the total, for a character with a class and no skill for the weapon. */
export const UNSKILLED_ATTACK_PENALTY = -2
/** A monster gains a die per this many levels (the cleric's row). */
export const MONSTER_LEVELS_PER_ATTACK_DIE = 2
/** The automatic hit chance per attacker level (at least one level's worth). */
export const HIT_CHANCE_PER_LEVEL = 0.005
/** Added to a defender's defense value for the round ([Combat 31]). */
export const DEFEND_DEFENSE_BONUS = 2
/**
 * The hidden starter buff for a character with no class ([Combat 44]): added to
 * the attack total and to the defense value. Never shown to the player.
 */
export const STARTER_ATTACK_BONUS = 2
export const STARTER_DEFENSE_BONUS = 4

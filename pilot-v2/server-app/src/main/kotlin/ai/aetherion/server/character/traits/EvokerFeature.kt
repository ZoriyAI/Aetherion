package ai.aetherion.server

/**
 * Derives SRD 5.2.1 p82 Potent Cantrip from the earned [CharacterSheet] and the admitted spell's circle.
 * [CampaignSpellEffects] supplies the resolution policy and delegates all damage arithmetic to the combat engine.
 * World labels, spell schools and a spell's available damage never grant this subclass feature.
 */
internal fun CharacterSheet.hasPotentCantrip(spell: CampaignSpell): Boolean =
    basis == ClassBasis.WIZARD && level.value >= 3 && subclass == HeroSubclass.EVOKER && spell.cost.circle == 0

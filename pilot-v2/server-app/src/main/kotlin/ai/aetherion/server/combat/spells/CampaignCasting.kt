package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.TurnId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Resource
import ai.aetherion.rules.Trigger

/** Campaign admission and effect composition; CombatEngine owns all resource, roll and health transitions. */
internal class CampaignCasting(catalog: CatalogRepository) {
    private val headers = CampaignCastingCatalog(catalog)
    private val targets = CampaignCastingTargets(catalog)
    private val effects = CampaignSpellEffects(targets)
    val missiles = CampaignDartVolley(this)
    val rebuke: CampaignDamageReaction = CampaignDamageReaction(catalog)
    fun options(basis: ClassBasis): List<CampaignSpell> = CampaignSpell.entries.filter { headers.admitted(it, basis) }

    /** Offers every currently legal next target and an explicit way to leave the unrolled beams unused. */
    fun beamOrders(sheet: CharacterSheet, frame: CampaignBattleFrame, enemies: Set<ActorId>): List<String> {
        val pending = requireNotNull(frame.pendingBeams)
        require(pending.caster == sheet.hero)
        val targets = frame.state.fighters.keys.filter { available(pending.spell, sheet, frame, it, enemies) }
        return targets.map { "${pending.spell.name}:${it.raw}" } + "END_ELDRITCH_BLAST"
    }

    /** Produces explicit healing-slot choices while keeping historical first-circle and cantrip journal keys. */
    fun orders(sheet: CharacterSheet, frame: CampaignBattleFrame, enemies: Set<ActorId>): List<String> =
        sheet.spells.filter { it.resolution !is DartVolley }.flatMap { spell ->
            val circles = if (spell.resolution is Healing) {
                frame.state.fighters.getValue(sheet.hero).actor.slots.map { it.circle.value }
            } else {
                listOf(1)
            }
            circles.flatMap { circle ->
                frame.state.fighters.keys.filter { available(spell, sheet, frame, it, enemies, circle) }
                    .map { if (circle == 1) "${spell.name}:${it.raw}" else "${spell.name}:$circle:${it.raw}" }
            }
        } + missiles.orders(sheet, frame, enemies)

    /** Checks known preparation, targets, action timing and the exact requested slot without spending or rolling. */
    fun available(
        spell: CampaignSpell,
        sheet: CharacterSheet,
        frame: CampaignBattleFrame,
        target: ActorId,
        enemies: Set<ActorId>,
        circle: Int = 1,
    ): Boolean = spell.resolution !is DamageReaction &&
        known(spell, sheet) &&
        continuation(spell, sheet, frame) &&
        frameReady(sheet, frame) &&
        casterReady(spell, sheet, frame) &&
        targets.available(spell, sheet, frame, target, enemies) &&
        paymentReady(spell, sheet, frame, target, enemies, circle)

    private fun known(spell: CampaignSpell, sheet: CharacterSheet): Boolean = spell in sheet.spells && headers.admitted(spell, sheet.basis)

    private fun continuation(spell: CampaignSpell, sheet: CharacterSheet, frame: CampaignBattleFrame): Boolean =
        frame.pendingBeams?.let { it.caster == sheet.hero && it.spell == spell } ?: true

    private fun frameReady(sheet: CharacterSheet, frame: CampaignBattleFrame): Boolean = frame.order.current == sheet.hero &&
        !frame.truce &&
        !frame.deathSaveDue &&
        frame.passage == null &&
        frame.state.window == null &&
        frame.state.awaitingConcentration == null &&
        frame.state.version <= Long.MAX_VALUE - 3 &&
        frame.order.entries.map { it.actor }.toSet() == frame.state.fighters.keys

    private fun casterReady(spell: CampaignSpell, sheet: CharacterSheet, frame: CampaignBattleFrame): Boolean {
        val caster = frame.state.fighters[sheet.hero] ?: return false
        return !caster.unableToAct &&
            !caster.death.dead &&
            !sheet.armorProfile.untrainedArmor &&
            (frame.pendingBeams != null || (caster.resources[Resource(spell.cost.pool)]?.left ?: 0) > 0)
    }

    private fun paymentReady(
        spell: CampaignSpell,
        sheet: CharacterSheet,
        frame: CampaignBattleFrame,
        target: ActorId,
        enemies: Set<ActorId>,
        circle: Int,
    ): Boolean = when (spell.resolution) {
        is Healing -> circle >= spell.cost.circle && frame.canSpendSlot(sheet.hero, circle)
        is SpellAttack -> spell.resolution.mode == SpellAttackMode.MELEE || targets.opposition(sheet, frame, target, enemies)
        is DartVolley -> frame.canSpendSlot(sheet.hero, circle)
        is SaveForNone -> targets.commoner(frame, target)
        is DamageReaction -> false
    }

    /** Pays the initial action once; a retained beam uses its original cast and resolves only its newly selected target. */
    fun perform(
        spell: CampaignSpell,
        sheet: CharacterSheet,
        frame: CampaignBattleFrame,
        target: ActorId,
        enemies: Set<ActorId>,
        combat: CombatEngine,
        circle: Int = 1,
    ): CampaignBattleFrame {
        require(available(spell, sheet, frame, target, enemies, circle))
        val trigger = Trigger(sheet.hero, target, TurnId("battle-${frame.order.round}-${frame.order.index}"))
        val payer = trigger.copy(target = sheet.hero)
        val paid = if (frame.pendingBeams != null) {
            frame
        } else {
            frame.copy(state = combat.apply(frame.state, payer, Effect.SpendResource(Resource(spell.cost.pool))))
        }
        return effects.perform(spell, sheet, paid, trigger, enemies, combat, SpellCircle(circle))
    }
}

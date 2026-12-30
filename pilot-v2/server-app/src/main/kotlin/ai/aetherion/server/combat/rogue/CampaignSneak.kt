package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.DamageBasis
import ai.aetherion.rules.Effect
import ai.aetherion.rules.MeleeOption
import ai.aetherion.rules.SneakAttack
import ai.aetherion.rules.Trigger

/** ADR-0093. Reconstructed from the attack decision and its die tape. Never persisted as a second combat snapshot. */
internal data class PendingSneak(val trigger: Trigger, val sneak: SneakAttack, val opportunity: Boolean, val strike: WeaponHit? = null) {
    init {
        require(opportunity == (strike == null))
    }
}

internal val sneakOrders = listOf(BattleOrder.SNEAK_ATTACK.name, BattleOrder.SKIP_SNEAK.name)

internal fun CampaignBattleFrame.sneakCandidate(
    profile: CampaignBattleProfile,
    sheet: CharacterSheet?,
    allies: Set<ActorId>,
): SneakAttack? {
    if (!offerSneak || sheet == null || sheet.hero != next || sheet.basis != ClassBasis.ROGUE) return null
    if (!profile.finesse(sheet)) return null
    return SneakAttack(sheet.level.value, allies - sheet.hero)
}

internal fun CampaignBattleFrame.sneakView(name: (ActorId) -> String): Map<String, Any> {
    val pending = pendingSneak ?: return emptyMap()
    val hit = requireNotNull(state.test)
    require(hit.trigger == pending.trigger && hit.success)
    return mapOf(
        "sneak" to mapOf(
            "target" to name(pending.trigger.target),
            "dice" to pending.sneak.dice,
            "critical" to hit.critical,
            "opportunity" to pending.opportunity,
        ),
    )
}

internal fun CampaignBattleFrame.replayedOffer(marker: Boolean?): CampaignBattleFrame {
    require(marker != false && (pendingSneak != null) == (marker == true))
    return copy(offerSneak = false)
}

/** One damage application, followed by the mastery bound to this particular attack. */
internal data class WeaponHit(val trigger: Trigger, val option: MeleeOption, val mastery: PartyWeaponMasteryOrder? = null) {
    fun resolve(frame: CampaignBattleFrame, combat: CombatEngine, sheet: CharacterSheet?, sneak: SneakAttack?): CampaignBattleFrame {
        val attack = frame.state
        val hit = requireNotNull(attack.test).success
        if (sneak != null && sneak.eligible(attack, trigger)) {
            val pending = PendingSneak(trigger, sneak, opportunity = false, strike = this)
            return frame.copy(state = clear(attack, sheet), pendingSneak = pending, hit = true, damage = null)
        }
        return finish(frame, combat, sheet, hit, null)
    }

    fun finish(
        frame: CampaignBattleFrame,
        combat: CombatEngine,
        sheet: CharacterSheet?,
        hit: Boolean,
        extra: SneakAttack?,
    ): CampaignBattleFrame {
        val damage = Effect.DealDamage(
            option.strike,
            option.damageBonus,
            DamageBasis.ATTACK,
            sneak = extra,
            damageDiceRule = option.damageDiceRule,
            attackAbility = option.attackAbility,
            weaponOrUnarmed = true,
        )
        val after = combat.apply(frame.state, trigger, damage)
        val affected = if (mastery == null) {
            after
        } else {
            PartyWeaponMastery.resolve(after, trigger, requireNotNull(sheet), mastery, hit, combat)
        }
        return frame.copy(
            state = clear(affected, sheet),
            pendingSneak = null,
            hit = hit,
            damage = after.impact?.taken ?: 0,
            frenzyDice = after.impact?.firstHitDice ?: 0,
        )
    }

    private fun clear(state: CombatState, sheet: CharacterSheet?) = if (sheet == null) state else CampaignBattleArmor.clear(state, sheet)
}

internal fun CampaignBattleFrame.finishStrike(sheet: CharacterSheet, combat: CombatEngine, use: Boolean): CampaignBattleFrame {
    val pending = requireNotNull(pendingSneak)
    require(pending.trigger.source == sheet.hero && pending.sneak.eligible(state, pending.trigger))
    val strike = requireNotNull(pending.strike)
    return strike.finish(this, combat, sheet, hit = true, extra = pending.sneak.takeIf { use })
}

private val sneakName = Regex("""(?iuU)\b(?:коварн(?:ая|ой|ую|ою) атак(?:а|и|у|ой|ою|е)|sneak[ -]attack)\b""")

/** A closed hit cannot be reopened, and a forced-choice suggestion must not invent movement. */
internal fun CampaignSessionV2.sneakClarification(line: HeroLine, language: RuleLanguage): CampaignSessionV2? {
    val text = SceneResidents.normalizeName(line.words)
    if (!sneakName.containsMatchIn(text)) return null
    if (base.story.group.heroes.single { it.seat == line.seat }.basis != ClassBasis.ROGUE) return null
    if (residents.mentioned(base.story.world, text).isNotEmpty()) return null
    val help = when (language) {
        RuleLanguage.RU -> "Коварную атаку можно выбрать после подходящего попадания, до броска урона. Что вы хотите сделать?"
        RuleLanguage.EN -> "You can choose Sneak Attack after a qualifying hit, before rolling damage. What would you like to do?"
    }
    return copy(base = base.copy(answer = Narration(NarrationKind.ASK, help, "")))
}

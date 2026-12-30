package ai.aetherion.arch

import com.tngtech.archunit.core.importer.ClassFileImporter
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/**
 * Bytecode fence for internal vitality construction and each named transition's exact owner.
 * Restore and assembly permit reviewed adapters, never a whole package. Compiler probes separately
 * cover external test consumers; reflection and provenance of restored facts remain outside this fence.
 */
internal class VitalityOwnershipTest {
    private val classes by lazy {
        ClassFileImporter().importPackages("ai.aetherion").filter { ArchitecturePolicy.module(it.name) != null }
    }

    @Test
    fun actorReconstructionHasOnlyReviewedCallSites() {
        assertEquals(codecCallers, callersOf("ai.aetherion.domain.ActorStateCodec", "restore"))
        val constructors = classes.flatMap { it.constructorCallsFromSelf + it.constructorReferencesFromSelf }
            .filter { it.target.owner.name == ACTOR }
            .map { site(it.origin.owner.name, it.origin.name) }.toSet()
        assertEquals(
            setOf(
                "$ACTOR.<init>",
                "$ACTOR.withResolvedHealth",
                "$ACTOR.withConcentration",
                "$ACTOR.withResolvedSlots",
                "$ACTOR.withId",
                "ai.aetherion.domain.ActorStateCodec.restore",
            ),
            constructors,
        )
    }

    @Test
    fun eachActorTransitionHasOneRuleOwner() {
        val owners = mapOf(
            "withResolvedHealth" to setOf("ai.aetherion.rules.Combatant.applyHealth"),
            "withConcentration" to setOf("ai.aetherion.rules.Combatant.applyHealth", "ai.aetherion.rules.Combatant.changeConcentration"),
            "withResolvedSlots" to setOf("ai.aetherion.rules.SpellSlotPool.transition"),
            "withId" to setOf("ai.aetherion.rules.CombatantTransitionsKt.reidentified"),
        )
        for ((method, permitted) in owners) assertEquals(permitted, callersOf(ACTOR, method), method)
        assertTrue(classes.single { it.name == ACTOR }.methods.none { method(it.name) == "withVitals" }, "Broad vitality transition")
    }

    @Test
    fun combatantConstructionAndCopyCannotEscapeTheRulesOwner() {
        val constructors = classes.flatMap { it.constructorCallsFromSelf + it.constructorReferencesFromSelf }
            .filter { it.target.owner.name == COMBATANT }
            .map { site(it.origin.owner.name, it.origin.name) }.toSet()
        assertEquals(setOf("$COMBATANT.<init>", "$COMBATANT.copy", "ai.aetherion.rules.CombatantFactory.assemble"), constructors)
        val copies = callersOf(COMBATANT, "copy")
        assertTrue(copies.isNotEmpty(), "Copy gate must observe real rule transitions")
        val outside = copies.filter { ArchitecturePolicy.module(it.substringBeforeLast('.')) != "rules" }
        assertTrue(outside.isEmpty(), "Combatant.copy outside its owning module: $outside")
        assertEquals(factoryCallers, callersOf("ai.aetherion.rules.CombatantFactory", "assemble"))
    }

    @Test
    fun externalProjectionTransitionsHaveOnlyReviewedCallSites() {
        for ((transition, callers) in projectionCallers) {
            assertEquals(callers, callersOf("ai.aetherion.rules.CombatantTransitionsKt", transition), transition)
        }
    }

    /** Adapters can reconstruct a grant, but may not decide when a hit earns or consumes its extra damage. */
    @Test
    fun earnedStrikeHasSingleDeclarationAndDamageOwners() {
        val owner = "ai.aetherion.rules.FirstHitRiderKt"
        val hit = setOf("ai.aetherion.rules.HealthEffects.hurt")
        assertEquals(setOf("ai.aetherion.rules.RecklessAttackKt.recordRecklessAttack"), callersOf(owner, "armsFirstHit"))
        assertEquals(hit, callersOf(owner, "firstHitDice"))
        assertEquals(hit, callersOf(owner, "spendFirstHit"))
        val grants = callersOf("ai.aetherion.server.FirstHitFeatureKt", "getFirstHitRider")
        assertEquals(setOf("ai.aetherion.server.RuntimeStateMapping.toCombatant"), grants)
    }

    /** Includes callable references and Kotlin default bridges, not just ordinary invocation syntax. */
    private fun callersOf(owner: String, name: String): Set<String> = classes.flatMap { it.accessesFromSelf }
        .filter { it.target.owner.name == owner && method(it.target.name) == name && it.origin.owner.name != owner }
        .map { site(it.origin.owner.name, it.origin.name) }.toSet()

    private fun method(name: String) = name.substringBefore('-').substringBefore('$')
    private fun site(owner: String, name: String) = owner.substringBefore('$') + "." + method(name)

    private companion object {
        const val ACTOR = "ai.aetherion.domain.ActorState"
        const val COMBATANT = "ai.aetherion.rules.Combatant"
        val codecCallers = setOf(
            "ai.aetherion.server.CampaignBattleProfile.unit",
            "ai.aetherion.server.CharacterSheet.actorState",
            "ai.aetherion.server.FireTranscript.initial",
            "ai.aetherion.server.ItemSession.prepare",
            "ai.aetherion.server.LongRestSetup.start",
            "ai.aetherion.server.Marcher.fighter",
            "ai.aetherion.server.MeleeTranscript.initial",
            "ai.aetherion.server.RuntimeStateMapping.toCombatant",
            "ai.aetherion.server.SnapshotStateKt.decodeActor",
        )
        val factoryCallers = setOf(
            "ai.aetherion.server.CampaignBattleProfile.unit",
            "ai.aetherion.server.FireTranscript.initial",
            "ai.aetherion.server.LongRestSetup.start",
            "ai.aetherion.server.Marcher.fighter",
            "ai.aetherion.server.MeleeTranscript.initial",
            "ai.aetherion.server.RuntimeStateMapping.toCombatant",
        )
        val projectionCallers = mapOf(
            "relocated" to setOf("ai.aetherion.server.PartyBattle.formation", "ai.aetherion.server.PartyTacticsCandidates.situation"),
            "reidentified" to setOf("ai.aetherion.server.PartyBattle.formation", "ai.aetherion.server.CampaignHandsSceneKt.peacefulHands"),
            "withReadiedResource" to setOf("ai.aetherion.server.SceneRageKt.sceneTurn"),
            "withModifier" to setOf("ai.aetherion.server.CampaignBattleArmor.apply", "ai.aetherion.server.CampaignBattleArmor.clear"),
            "withSituationalModifiers" to setOf("ai.aetherion.server.CharacterSheetCheckKt.rollCheck"),
        )
    }
}

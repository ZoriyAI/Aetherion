package ai.aetherion.arch

import com.tngtech.archunit.core.importer.ClassFileImporter
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Path

/** Build-enforced HP ownership and mutation proof; fixture snippets never enter production or saved games. */
internal class HealthAuthorityTest {
    private val root = Path.of(requireNotNull(System.getProperty("aetherion.root"))).toAbsolutePath().normalize()

    @Test
    fun productionHpWritesBelongToTheAdjudicatorOrExactTrustedProjections() {
        val failures = ArchitecturePolicy.modules.keys.flatMap { module ->
            ArchitecturePolicy.sources(module).flatMap { (path, source) ->
                HealthAuthorityPolicy.violations(root.relativize(path).joinToString("/"), source)
            }
        }
        assertTrue(failures.isEmpty(), failures.joinToString("\n"))
    }

    @Test
    fun bytecodeConstructorsCannotHideBehindImportsAliasesOrPositionalCalls() {
        val classes = ClassFileImporter().importPackages("ai.aetherion").filter { ArchitecturePolicy.module(it.name) != null }
        val actorCalls = classes.flatMap { it.constructorCallsFromSelf }
            .filter { it.target.owner.name == "ai.aetherion.domain.ActorState" }
        assertFalse(actorCalls.isEmpty())
        val failures = actorCalls.filter { call ->
            val owner = call.origin.owner.name.substringBefore('$')
            val method = call.origin.name.substringBefore('-').substringBefore('$')
            "$owner.$method" !in actorConstructorOwners
        }
        assertTrue(failures.isEmpty(), failures.joinToString("\n"))
        val resolved = classes.flatMap { it.accessesFromSelf }.filter {
            it.target.owner.name == "ai.aetherion.rules.HealthResolution" &&
                it.origin.owner.name.substringBefore('$') != "ai.aetherion.rules.HealthResolution"
        }
        assertFalse(resolved.isEmpty())
        val illegal = resolved.filter {
            it.origin.owner.name.substringBefore('$') !in setOf("ai.aetherion.rules.CombatantHealth", "ai.aetherion.rules.Combatant")
        }
        assertTrue(illegal.isEmpty(), illegal.joinToString("\n"))
    }

    @Test
    fun theSourceFenceRejectsWhitespaceCommentsCompoundAndPositionalMutations() {
        val mutants = listOf(
            "fun cheat() = actor.copy(\n currentHp /* replacing */ = 999\n)",
            "fun cheat() = unit.update(\n hp /* outer /* nested */ tail */ = 999\n)",
            "fun cheat() { actor . currentHp += 1 }",
            "fun cheat() { actor.hp++ }",
            "fun cheat() { ++hp }",
            "fun cheat(actor: ActorRuntimeState) = actor.copy(hero, armor, 999, maximum)",
            "fun cheat() = ActorState(id, HitPoints(999), maximum)",
            "fun cheat() = ai.aetherion.domain.ActorState(id, hp, maximum)",
            "fun cheat() = HealthResolution(999, maximum, 0, death)",
            "fun cheat() = actor.copy(`currentHp` = 999)",
            "fun cheat() = unit.copy(actor = sheet.actorState(sheet.maximumHp))",
        )
        for (mutant in mutants) assertFalse(HealthAuthorityPolicy.violations("other/CombatState.kt", mutant).isEmpty(), mutant)
        assertTrue(
            HealthAuthorityPolicy.violations(
                "other/CombatState.kt",
                """
            // actor.copy(currentHp = 999)
            /* nested /* unit.update(hp = 999) */ ActorState(id, hp, hp) */
            val text = "actor.copy(currentHp = 999)"
            val hp = state.actor.hp.value
            fun read() = hp == 999
            fun preserve() = actor.copy(point = point, conditions = conditions)
            fun unrelated(label: Label) = label.copy(text, locale)
        """,
            ).isEmpty(),
        )
    }

    @Test
    fun exceptionsDoNotAuthorizeAnotherFileFunctionOrReplacementExpression() {
        val path = "$SERVER/persistence/runtime/RuntimeStateMapping.kt"
        val allowed = "fun update() = copy(currentHp = unit.actor.hp.value)"
        assertTrue(HealthAuthorityPolicy.violations(path, allowed).isEmpty())
        assertFalse(HealthAuthorityPolicy.violations("other/RuntimeStateMapping.kt", allowed).isEmpty())
        assertFalse(HealthAuthorityPolicy.violations(path, allowed.replace("update", "cheat")).isEmpty())
        assertFalse(HealthAuthorityPolicy.violations(path, allowed.replace("unit.actor.hp.value", "unit.actor.hp.value + 1")).isEmpty())
        val neighbor = allowed + "\nfun cheat() = copy(currentHp = unit.actor.hp.value)"
        assertEquals(1, HealthAuthorityPolicy.violations(path, neighbor).size)
    }

    @Test
    fun liveProductionMutationsAreRejectedWithoutChangingAnySourceFile() {
        val mutations = listOf(
            Triple("server-app", "RuntimeStateMapping.kt", "unit.actor.hp.value" to "unit.actor.hp.value + 1"),
            Triple("server-app", "CampaignRest.kt", "currentHp = step.remaining.hp.value" to "currentHp = actor.maxHp"),
            Triple("server-app", "CampaignHandsScene.kt", "hp = hp.value" to "hp = memory.health.hp + amount"),
            Triple("server-app", "LevelAward.kt", "Math.addExact(actor.currentHp, gain)" to "Math.addExact(actor.maxHp, gain)"),
            Triple("core-rules", "CombatState.kt", "HitPoints(result.hp)" to "HitPoints(999)"),
            Triple("core-rules", "SpellSlotPool.kt", "before.hp," to "before.maxHp,"),
        )
        for ((module, filename, change) in mutations) {
            val (path, source) = ArchitecturePolicy.sources(module).single { it.first.fileName.toString() == filename }
            assertTrue(source.contains(change.first), "Mutation target disappeared: $filename: ${change.first}")
            val changed = source.replace(change.first, change.second)
            val failures = HealthAuthorityPolicy.violations(root.relativize(path).joinToString("/"), changed)
            assertFalse(failures.isEmpty(), "Surviving mutation: $filename: $change")
        }
    }
}

private const val SERVER = "server-app/src/main/kotlin/ai/aetherion/server"

/** The source guard additionally checks exact health arguments within each compiled construction owner. */
private val actorConstructorOwners = setOf(
    "ai.aetherion.domain.ActorState.<init>",
    "ai.aetherion.rules.Combatant.applyHealth", "ai.aetherion.rules.Combatant.changeConcentration",
    "ai.aetherion.rules.SpellSlotPool.transition",
    "ai.aetherion.server.RuntimeStateMapping.toCombatant", "ai.aetherion.server.LongRestSetup.start",
    "ai.aetherion.server.Marcher.fighter", "ai.aetherion.server.CampaignBattleProfile.unit",
    "ai.aetherion.server.ItemSession.prepare", "ai.aetherion.server.CharacterSheet.actorState",
    "ai.aetherion.server.PartyBattle.formation", "ai.aetherion.server.CampaignHandsSceneKt.peacefulHands",
    "ai.aetherion.server.SnapshotStateKt.decodeActor", "ai.aetherion.server.FireTranscript.initial",
    "ai.aetherion.server.MeleeTranscript.initial",
)

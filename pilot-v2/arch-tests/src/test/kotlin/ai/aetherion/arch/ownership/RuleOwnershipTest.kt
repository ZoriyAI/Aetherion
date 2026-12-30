package ai.aetherion.arch

import com.tngtech.archunit.core.importer.ClassFileImporter
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path

/** ADR-0128. Tests may keep independent numerical oracles. */
class RuleOwnershipTest {
    private val root = Path.of(requireNotNull(System.getProperty("aetherion.root"))).toAbsolutePath().normalize()

    @Test
    fun characterArithmeticAndJevProviderHaveOneOwner() {
        val violations = ArchitecturePolicy.modules.keys.flatMap { module ->
            ArchitecturePolicy.sources(module).flatMap { (path, source) ->
                ownershipViolations(root.relativize(path).joinToString("/"), source)
            }
        }
        assertTrue(violations.isEmpty(), violations.joinToString("\n"))
    }

    @Test
    fun mutationsOutsideOwnersAreDetectedEvenWithTheSameFileName() {
        val duplicate = """
            fun mod(score: Int) = Math.floorDiv(
              score /* same rule */ - 10, 2)
            fun bonus(level: Int) = 2 + (level - 1) / 4
            val snapshot = "typesafe/jev-1.16-20261216"
            val api = "https://openrouter.ai/api/v1/decisions"
        """
        assertEquals(4, ownershipViolations("other/CharacterNumbers.kt", duplicate).size)
        assertEquals(1, ownershipViolations("other/Actor.kt", "fun m(v: Int) = (v - 10) / 2").size)
        assertTrue(ownershipViolations("other/Actor.kt", "// (v - 10)/2\nval half = damage / 2").isEmpty())
    }

    @Test
    fun affectedAttackAndSaveCallersUseAbilityRollArithmetic() {
        val classes = ClassFileImporter().importPackages("ai.aetherion.server", "ai.aetherion.rules")
        val requiredCalls = listOf(
            Triple("ai.aetherion.server.CampaignBattleProfile", "attackBonus", "getTrainedBonus"),
            Triple("ai.aetherion.server.CampaignSpellEffects", "attackSpell", "getTrainedBonus"),
            Triple("ai.aetherion.server.CampaignSpellEffects", "saveForNone", "getSaveDc"),
            Triple("ai.aetherion.server.CampaignDamageReaction", "offer", "getSaveDc"),
            Triple("ai.aetherion.server.CharacterSheet", "savingThrowBonus", "bonus"),
            Triple("ai.aetherion.server.CampaignWeapons", "resolve", "bonus"),
            Triple("ai.aetherion.server.PartyWeaponMastery", "topple", "getSaveDc"),
            Triple("ai.aetherion.rules.MonkStrikes", "strike", "getTrainedBonus"),
        )
        for ((owner, method, operation) in requiredCalls) {
            val calls = classes.get(owner).methodCallsFromSelf.filter { it.origin.name.substringBefore('-') == method }
            assertTrue(
                calls.any { it.target.owner.name == "ai.aetherion.domain.AbilityRoll" && it.target.name.substringBefore('-') == operation },
                "$owner.$method must delegate to AbilityRoll.$operation; observed: ${calls.joinToString()}",
            )
        }
    }

    @Test
    fun oldAttackAndSaveArithmeticCopiesAreDetectedInEachAffectedCaller() {
        val mutants = listOf(
            "$SERVER/combat/encounters/CampaignBattleProfile.kt" to
                "fun attackBonus(sheet: CharacterSheet, actor: ActorId) = strength(sheet, actor) + " +
                "if (actor == npc) npcProficiency() else sheet.proficiencyBonus",
            "$SERVER/combat/spells/CampaignCasting.kt" to
                "Effect.AttackRoll(headers.modifier(sheet) + sheet.proficiencyBonus, path, enemies)",
            "$SERVER/combat/spells/CampaignSpellEffects.kt" to
                "Effect.AttackRoll(headers.modifier(sheet) + sheet.proficiencyBonus, path, enemies)",
            "$SERVER/combat/spells/CampaignCastingCatalog.kt" to
                "fun saveDc(sheet: CharacterSheet) = 8 + sheet.proficiencyBonus + modifier(sheet)",
            "$SERVER/inventory/equipment/CampaignWeapons.kt" to "modifier + if (proficient) sheet.proficiencyBonus else 0",
            "$SERVER/combat/mastery/PartyWeaponMastery.kt" to
                "DifficultyClass(8 + sheet.proficiencyBonus + sheet.abilityModifier(ability))",
            "$RULES/classes/monk/MonkStrikes.kt" to "attackBonus = Math.addExact(modifier, proficiency)",
        )
        for ((path, mutant) in mutants) {
            assertEquals(1, ownershipViolations(path, mutant).size, "Missed arithmetic copy: $path: $mutant")
            assertTrue(ownershipViolations(path, "// $mutant\nval damage = base + modifier").isEmpty(), path)
        }
        assertTrue(
            ownershipViolations(
                "$SERVER/combat/spells/CampaignCasting.kt",
                "val healing = faces.sum() + sheet.castingRoll().modifier + bonus",
            ).isEmpty(),
        )
        assertTrue(ownershipViolations("$RULES/classes/monk/MonkStrikes.kt", "val damage = Math.addExact(modifier, extraDamage)").isEmpty())
    }

    @Test
    fun onlyCommonAwardOperationMayAdvanceResourcesAndSpellSlots() {
        val classes = ClassFileImporter().importPackages("ai.aetherion.server")
        for (target in setOf("CharacterLevelSlots", "ClassResourceProgression")) {
            val callers = classes.flatMap { it.methodCallsFromSelf }
                .filter { it.target.owner.name == "ai.aetherion.server.$target" && it.target.name == "advance" }
                .map { it.origin.owner.name + "." + it.origin.name }.toSet()
            assertEquals(setOf("ai.aetherion.server.LevelAwardKt.apply"), callers, target)
        }
        val awards = classes.filter { it.isAssignableTo("ai.aetherion.server.LevelAward") && !it.isInterface }
        assertTrue(awards.size >= 2)
        for (award in awards) {
            assertTrue(award.methods.none { it.name == "apply" }, award.name)
            val writes = award.methodCallsFromSelf.filter { it.target.owner.name == "ai.aetherion.server.ActorRuntimeState" }
            assertTrue(writes.isEmpty(), writes.joinToString())
        }
    }

    @Test
    fun browserCannotRecreateClassRewardsOrAssignSubclassEligibility() {
        val source = root.resolve("mobile-shell/src/browser")
        require(Files.isRegularFile(source.resolve("campaign-growth.mjs")))
        val violations = Files.walk(source).use { files ->
            files.filter { it.toString().endsWith(".mjs") }
                .filter { duplicatesGrowth(Files.readString(it)) }.toList()
        }
        assertTrue(violations.isEmpty(), violations.joinToString())
        assertTrue(duplicatesGrowth("const subclasses = { BARBARIAN: 'BERSERKER', FIGHTER:'CHAMPION' }"))
        assertTrue(duplicatesGrowth("const hp = g.fixedGain + resilience"))
        assertTrue(duplicatesGrowth("return subclass === 'DRACONIC' ? 3 : 0"))
    }
}

private fun duplicatesGrowth(source: String): Boolean = Regex(
    """\b(?:fixedGain|gain|face)\s*\+\s*(?:resilience|(?:g\.)?modifier)\b|\bfixedGain\s*\+\s*\d+|""" +
        """['"]?BARBARIAN['"]?\s*:\s*['"]BERSERKER['"]|['"]DRACONIC['"]\s*\?\s*3\b""",
).containsMatchIn(ArchitecturePolicy.withoutComments(source))

private const val DOMAIN = "core-domain/src/main/kotlin/ai/aetherion/domain"
private const val RULES = "core-rules/src/main/kotlin/ai/aetherion/rules"
private const val SERVER = "server-app/src/main/kotlin/ai/aetherion/server"

private val rules = listOf(
    Regex("""-\s*10\s*(?:,\s*2\s*\)|\)\s*(?:/\s*2\b|\.floorDiv\(\s*2\s*\)))""") to "$DOMAIN/characters/CharacterNumbers.kt",
    Regex("""\b2\s*\+\s*\([^()]*?-\s*1\s*\)\s*/\s*4\b""") to "$DOMAIN/characters/CharacterNumbers.kt",
    Regex("""typesafe/jev-\d+\.\d+-\d{8}""") to "$SERVER/ai/jev/JevAdvisor.kt",
    Regex("""openrouter\.ai/api/v1/decisions""") to "$SERVER/ai/jev/JevServer.kt",
)

/** Narrow guards for the actual pre-AbilityRoll formulas; other arithmetic keeps its own owner. */
private val attackAndSaveCopies = mapOf(
    "$SERVER/combat/encounters/CampaignBattleProfile.kt" to
        Regex("""\bstrength\s*\(\s*sheet\s*,\s*actor\s*\)\s*\+\s*if\s*\(\s*actor\s*==\s*npc\s*\)"""),
    "$SERVER/combat/spells/CampaignCasting.kt" to
        Regex("""\bheaders\s*\.\s*modifier\s*\(\s*sheet\s*\)\s*\+\s*sheet\s*\.\s*proficiencyBonus\b"""),
    "$SERVER/combat/spells/CampaignSpellEffects.kt" to
        Regex("""\bheaders\s*\.\s*modifier\s*\(\s*sheet\s*\)\s*\+\s*sheet\s*\.\s*proficiencyBonus\b"""),
    "$SERVER/combat/spells/CampaignCastingCatalog.kt" to
        Regex("""\b8\s*\+\s*sheet\s*\.\s*proficiencyBonus\s*\+\s*modifier\s*\(\s*sheet\s*\)"""),
    "$SERVER/inventory/equipment/CampaignWeapons.kt" to
        Regex("""\bmodifier\s*\+\s*if\s*\(\s*proficient\s*\)\s*sheet\s*\.\s*proficiencyBonus\s*else\s*0\b"""),
    "$SERVER/combat/mastery/PartyWeaponMastery.kt" to
        Regex("""\b8\s*\+\s*sheet\s*\.\s*proficiencyBonus\s*\+\s*sheet\s*\.\s*abilityModifier\s*\("""),
    "$RULES/classes/monk/MonkStrikes.kt" to Regex("""\bMath\s*\.\s*addExact\s*\(\s*modifier\s*,\s*proficiency\s*\)"""),
)

private fun ownershipViolations(path: String, source: String): List<String> {
    val text = ArchitecturePolicy.withoutComments(source)
    val existing = rules.filter { (expression, owner) -> owner != path && expression.containsMatchIn(text) }
        .map { (_, owner) -> "$path duplicates a rule owned by $owner" }
    val attackOrSave = if (attackAndSaveCopies[path]?.containsMatchIn(text) == true) {
        listOf("$path duplicates arithmetic owned by $DOMAIN/characters/CharacterNumbers.kt AbilityRoll")
    } else {
        emptyList()
    }
    return existing + attackOrSave
}

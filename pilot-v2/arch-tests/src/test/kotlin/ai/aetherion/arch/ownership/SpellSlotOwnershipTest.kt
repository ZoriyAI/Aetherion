package ai.aetherion.arch

import com.tngtech.archunit.core.importer.ClassFileImporter
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** New rules cannot allocate a slot profile or duplicate the existing pool's arithmetic via data-class copy. */
internal class SpellSlotOwnershipTest {
    @Test
    fun slotCopiesHaveOneWriterAndConstructionIsLimitedToSnapshotReaders() {
        val classes = ClassFileImporter().importPackages("ai.aetherion")
            .filter { ArchitecturePolicy.module(it.name) != null }
        val copies = classes.flatMap { it.methodCallsFromSelf }
            .filter { it.target.owner.name == SLOT && it.target.name.substringBefore('-').substringBefore('$') == "copy" }
            .map { it.origin.owner.name.substringBefore('$') }.toSet() - SLOT
        assertEquals(setOf("ai.aetherion.rules.SpellSlotPool"), copies)
        val readers = classes.flatMap { it.constructorCallsFromSelf }
            .filter { it.target.owner.name == SLOT && it.origin.owner.name != SLOT }
            .map { it.origin.owner.name.substringBefore('$') + "." + it.origin.name.substringBefore('-') }.toSet()
        assertEquals(
            setOf(
                "ai.aetherion.server.LongRestSlot.slot",
                "ai.aetherion.server.RuntimeSlot.slot",
                "ai.aetherion.server.SnapshotStateKt.decodeActor",
            ),
            readers,
        )
    }

    /** A rule that copies a runtime DTO then calls slot() would evade a guard on SpellSlots alone. */
    @Test
    fun runtimeSlotCopiesAndConversionsStayOnTheSnapshotBoundary() {
        val classes = ClassFileImporter().importPackages("ai.aetherion").filter { ArchitecturePolicy.module(it.name) != null }
        val calls = classes.flatMap { it.accessesFromSelf }
            .filter { it.target.owner.name in adapters && it.target.owner.name != it.origin.owner.name }
            .filter { it.target.name.substringBefore('$') in setOf("copy", "<init>", "slot") }
            .map { call ->
                val owner = call.origin.owner.name.substringBefore('$').removePrefix("ai.aetherion.server.")
                val method = call.origin.name.substringBefore('-').substringBefore('$')
                "$owner.$method -> ${call.target.owner.simpleName}.${call.target.name.substringBefore('$')}"
            }.toSet()
        assertEquals(permitted, calls)
    }

    private companion object {
        val adapters = setOf("ai.aetherion.server.RuntimeSlot", "ai.aetherion.server.LongRestSlot")
        val permitted = setOf(
            "CharacterLevelSlots.forLevel -> RuntimeSlot.<init>",
            "CharacterLevelSlots.ordinary -> RuntimeSlot.<init>",
            "CharacterLevelSlots.advance -> RuntimeSlot.copy",
            "RuntimeStateMapping.toCombatant -> RuntimeSlot.copy",
            "RuntimeStateMapping.toCombatant -> RuntimeSlot.slot",
            "RuntimeStateMapping.update -> RuntimeSlot.copy",
            "RuntimeStateValidation.validateSlots -> RuntimeSlot.copy",
            "LongRestConsoleKt.receipt -> LongRestSlot.<init>",
            "LongRestSetup.start -> LongRestSlot.slot",
        )
        const val SLOT = "ai.aetherion.domain.SpellSlots"
    }
}

package ai.aetherion.skin

import ai.aetherion.observer.AppearanceKey
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class WorldSkinFailureTest {
    private val skin = IcuWorldSkin(dictionaries())

    @Test
    fun `missing messages dictionaries arguments and wrong argument types fail explicitly`() {
        failure(SkinError.MISSING_DICTIONARY) { skin.render(projected(), WorldSkinId("missing"), SkinLocale.EN) }
        failure(SkinError.MISSING_MESSAGE) { skin.format(worlds.first(), SkinLocale.EN, MessageKey("missing")) }
        failure(SkinError.MISSING_ARGUMENT) { skin.format(worlds.first(), SkinLocale.EN, turnsKey) }
        failure(SkinError.INVALID_ARGUMENT) {
            skin.format(worlds.first(), SkinLocale.EN, turnsKey, mapOf("count" to MessageArgument.Text("unknown")))
        }
    }

    @Test
    fun `broken dictionaries are rejected before rendering`() {
        val dictionary = dictionaries().first()
        failure(SkinError.DUPLICATE_DICTIONARY) { IcuWorldSkin(dictionaries() + dictionary) }
        failure(SkinError.INCOMPLETE_LOCALES) { IcuWorldSkin(listOf(dictionary)) }
        failure(SkinError.INCOMPLETE_LOCALES) { IcuWorldSkin(emptyList()) }
        val missing = SkinDictionary(dictionary.worldId, dictionary.locale, emptyMap(), dictionary.appearances)
        failure(SkinError.KEY_SET_MISMATCH) { IcuWorldSkin(listOf(missing) + dictionaries().drop(1)) }
        val broken =
            SkinDictionary(dictionary.worldId, dictionary.locale, dictionary.messages + (turnsKey to "{broken"), dictionary.appearances)
        failure(SkinError.INVALID_PATTERN) { IcuWorldSkin(listOf(broken) + dictionaries().drop(1)) }
    }

    @Test
    fun `absent appearance fails instead of falling back to identified entry`() {
        val dictionaries = dictionaries().map {
            SkinDictionary(it.worldId, it.locale, it.messages, it.appearances.filterKeys { key -> key != apparentKey })
        }
        failure(SkinError.MISSING_APPEARANCE) { IcuWorldSkin(dictionaries).render(projected(), worlds.first(), SkinLocale.EN) }
    }

    @Test
    fun `dictionary and rendered snapshots reject caller mutation`() {
        val dictionary = dictionaries().first()
        val messages = dictionary.messages.toMutableMap()
        val appearances = dictionary.appearances.toMutableMap()
        val copy = SkinDictionary(dictionary.worldId, dictionary.locale, messages, appearances)
        messages[turnsKey] = "modified"
        appearances[AppearanceKey("other")] = appearances.values.first()
        assertEquals(dictionary.messages, copy.messages)
        assertEquals(dictionary.appearances, copy.appearances)
        assertThrows(UnsupportedOperationException::class.java) { (copy.messages as MutableMap).clear() }
        val result = skin.render(projected(), worlds.first(), SkinLocale.RU)
        assertThrows(UnsupportedOperationException::class.java) { (result.entities as MutableList).clear() }
    }

    private fun failure(reason: SkinError, action: () -> Unit) {
        assertEquals(reason, assertThrows(SkinFailure::class.java, action).reason)
    }
}

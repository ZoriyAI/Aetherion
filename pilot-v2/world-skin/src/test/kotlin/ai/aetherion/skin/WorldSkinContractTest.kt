package ai.aetherion.skin

import ai.aetherion.observer.EntityKnowledge
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Test

/** Any future localization adapter inherits this same behavioral contract. */
abstract class WorldSkinContractTest {
    abstract fun createSkin(dictionaries: List<SkinDictionary>): WorldSkin

    @Test
    fun `world and language change presentation while retaining the exact mechanical projection`() {
        val skin = createSkin(dictionaries())
        val source = projected()
        worlds.forEach { world ->
            SkinLocale.entries.forEach { locale ->
                val result = skin.render(source, world, locale)
                assertSame(source, result.source)
                assertSame(source.entities.single(), result.entities.single().source)
                assertEquals(world, result.worldId)
                assertEquals(locale, result.locale)
                assertFalse(result.entities.single().displayName.contains("Secret"))
                assertFalse(result.entities.single().description.contains("Секретный"))
            }
        }
    }

    @Test
    fun `personal alias is literal data and never becomes an ICU pattern`() {
        val skin = createSkin(dictionaries())
        val alias = "{count, plural, one{secret} other{unsafe}}"
        val source = projected(knowledge = mapOf(observer to EntityKnowledge(personalAlias = alias)))
        val result = skin.render(source, worlds.first(), SkinLocale.EN).entities.single()
        assertEquals(alias, result.displayName)
        assertEquals("You see $alias.", result.description)
    }

    @Test
    fun `ICU plural grammar handles Russian and English without sentence concatenation`() {
        val skin = createSkin(dictionaries())
        val cases = mapOf(1L to "1 ход", 2L to "2 хода", 5L to "5 ходов", 21L to "21 ход")
        cases.forEach { (count, expected) ->
            assertEquals(expected, skin.format(worlds.first(), SkinLocale.RU, turnsKey, mapOf("count" to MessageArgument.Count(count))))
        }
        assertEquals("1 turn", skin.format(worlds.first(), SkinLocale.EN, turnsKey, mapOf("count" to MessageArgument.Count(1))))
        assertEquals("5 turns", skin.format(worlds.first(), SkinLocale.EN, turnsKey, mapOf("count" to MessageArgument.Count(5))))
    }
}

class IcuWorldSkinContractTest : WorldSkinContractTest() {
    override fun createSkin(dictionaries: List<SkinDictionary>): WorldSkin = IcuWorldSkin(dictionaries)
}

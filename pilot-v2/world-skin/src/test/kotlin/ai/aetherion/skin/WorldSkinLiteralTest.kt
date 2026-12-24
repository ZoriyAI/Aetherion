package ai.aetherion.skin

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Test

class WorldSkinLiteralTest {
    @Test
    fun `catalog names preserve natural double braces quotes hash markup and backslashes`() {
        val name = "{{rune}} 'quoted' # <metal> \\ предмет"
        val dictionaries = dictionaries().map { it.withLiteralMessage(MessageKey("object.apparent.name"), name) }
        val skin = IcuWorldSkin(dictionaries)
        val view = projected()
        SkinLocale.entries.forEach { locale ->
            val result = skin.render(view, worlds.first(), locale)
            assertEquals(name, result.entities.single().displayName)
            assertEquals(if (locale == SkinLocale.RU) "Перед вами $name." else "You see $name.", result.entities.single().description)
            assertSame(view, result.source)
        }
    }

    @Test
    fun `literal replacement produces a new immutable dictionary`() {
        val source = dictionaries().first()
        val key = MessageKey("object.apparent.name")
        val changed = source.withLiteralMessage(key, "{{untrusted}}")
        assertEquals(MessageTemplate.Icu(source.messages.getValue(key)), source.templates[key])
        assertEquals(MessageTemplate.Literal("{{untrusted}}"), changed.templates[key])
        assertEquals(source.appearances, changed.appearances)
    }
}

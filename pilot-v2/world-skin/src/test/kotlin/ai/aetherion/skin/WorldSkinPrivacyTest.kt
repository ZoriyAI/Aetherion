package ai.aetherion.skin

import ai.aetherion.observer.EntityKnowledge
import ai.aetherion.observer.IdentityKnowledge
import ai.aetherion.observer.ObserverView
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class WorldSkinPrivacyTest {
    private val skin = IcuWorldSkin(dictionaries())

    @Test
    fun `changing skins and languages cannot reveal a foreign identity or alias`() {
        val source = projected(
            knowledge = mapOf(
                other to EntityKnowledge(IdentityKnowledge.IDENTIFIED, personalAlias = "Another player's secret"),
            ),
        )
        worlds.forEach { world ->
            SkinLocale.entries.forEach { locale ->
                assertPrivate(source, world, locale)
            }
        }
    }

    @Test
    fun `identification reveals only the observer's identified appearance`() {
        val before = projected()
        val after = projected(knowledge = mapOf(observer to EntityKnowledge(IdentityKnowledge.IDENTIFIED)))
        worlds.forEach { world ->
            val unknown = skin.render(before, world, SkinLocale.EN).entities.single()
            val known = skin.render(after, world, SkinLocale.EN).entities.single()
            assertTrue(unknown.displayName.startsWith("Wrapped object"))
            assertTrue(known.displayName.startsWith("Secret staff"))
            assertEquals(before.entities.single().hp, after.entities.single().hp)
        }
    }

    @Test
    fun `six mechanical profiles across six worlds preserve HP AC and plus one HP mutation`() {
        listOf(6, 8, 10, 12, 14, 16).forEach { initialHp ->
            val before = projected(initialHp)
            val after = projected(initialHp + 1)
            worlds.forEach { world ->
                val original = skin.render(before, world, SkinLocale.RU).entities.single().source
                val changed = skin.render(after, world, SkinLocale.EN).entities.single().source
                assertEquals(initialHp, original.hp?.value)
                assertEquals(1, changed.hp!!.value - original.hp!!.value)
                assertEquals(original.armorClass, changed.armorClass)
                assertEquals(original.publicRef, changed.publicRef)
                assertEquals(original.magicDetection, changed.magicDetection)
            }
        }
    }

    private fun assertPrivate(source: ObserverView, world: WorldSkinId, locale: SkinLocale) {
        val output = skin.render(source, world, locale).entities.single().toString()
        listOf("Secret staff", "Секретный посох", "Another player", "secret-staff").forEach {
            assertFalse(output.contains(it), output)
        }
    }
}

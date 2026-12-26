package ai.aetherion.rules

import ai.aetherion.domain.BlueprintId

enum class HeroArmorCategory { LIGHT, MEDIUM, HEAVY, SHIELD }

/** Stable choices only. Numeric equipment facts belong to the pinned catalog. */
enum class HeroArmor(val category: HeroArmorCategory, val blueprintId: BlueprintId) {
    PADDED(HeroArmorCategory.LIGHT, BlueprintId("armor:padded-armor")),
    LEATHER(HeroArmorCategory.LIGHT, BlueprintId("armor:leather-armor")),
    STUDDED_LEATHER(HeroArmorCategory.LIGHT, BlueprintId("armor:studded-leather-armor")),
    HIDE(HeroArmorCategory.MEDIUM, BlueprintId("armor:hide-armor")),
    CHAIN_SHIRT(HeroArmorCategory.MEDIUM, BlueprintId("armor:chain-shirt")),
    SCALE_MAIL(HeroArmorCategory.MEDIUM, BlueprintId("armor:scale-mail")),
    BREASTPLATE(HeroArmorCategory.MEDIUM, BlueprintId("armor:breastplate")),
    HALF_PLATE(HeroArmorCategory.MEDIUM, BlueprintId("armor:half-plate-armor")),
    RING_MAIL(HeroArmorCategory.HEAVY, BlueprintId("armor:ring-mail")),
    CHAIN_MAIL(HeroArmorCategory.HEAVY, BlueprintId("armor:chain-mail")),
    SPLINT(HeroArmorCategory.HEAVY, BlueprintId("armor:splint-armor")),
    PLATE(HeroArmorCategory.HEAVY, BlueprintId("armor:plate-armor")),
    SHIELD(HeroArmorCategory.SHIELD, BlueprintId("armor:shield")),
}

enum class CharacterSheetDefense { STANDARD, BARBARIAN, MONK }

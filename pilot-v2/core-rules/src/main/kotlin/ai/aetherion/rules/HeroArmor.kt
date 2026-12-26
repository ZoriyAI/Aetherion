package ai.aetherion.rules

enum class HeroArmorCategory { LIGHT, MEDIUM, HEAVY, SHIELD }

/** SRD 5.2.1 p.92. A shield is a separate held item, never a suit of armor. */
enum class HeroArmor(
    val category: HeroArmorCategory,
    val baseAc: Int,
    val strength: Int? = null,
    val stealthDisadvantage: Boolean = false,
) {
    PADDED(HeroArmorCategory.LIGHT, 11, stealthDisadvantage = true),
    LEATHER(HeroArmorCategory.LIGHT, 11),
    STUDDED_LEATHER(HeroArmorCategory.LIGHT, 12),
    HIDE(HeroArmorCategory.MEDIUM, 12),
    CHAIN_SHIRT(HeroArmorCategory.MEDIUM, 13),
    SCALE_MAIL(HeroArmorCategory.MEDIUM, 14, stealthDisadvantage = true),
    BREASTPLATE(HeroArmorCategory.MEDIUM, 14),
    HALF_PLATE(HeroArmorCategory.MEDIUM, 15, stealthDisadvantage = true),
    RING_MAIL(HeroArmorCategory.HEAVY, 14, stealthDisadvantage = true),
    CHAIN_MAIL(HeroArmorCategory.HEAVY, 16, 13, true),
    SPLINT(HeroArmorCategory.HEAVY, 17, 15, true),
    PLATE(HeroArmorCategory.HEAVY, 18, 15, true),
    SHIELD(HeroArmorCategory.SHIELD, 2),
}

enum class CharacterSheetDefense { STANDARD, BARBARIAN, MONK }

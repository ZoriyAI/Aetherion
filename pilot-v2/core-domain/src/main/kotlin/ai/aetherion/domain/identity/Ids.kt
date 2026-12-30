package ai.aetherion.domain

@JvmInline
value class EntityId(val raw: String) {
    init {
        require(raw.isNotBlank() && raw.length <= 256 && raw.none(Char::isISOControl))
    }
}

@JvmInline
value class BlueprintId(val raw: String) {
    init {
        require(raw.isNotBlank() && raw.length <= 256 && raw.none(Char::isISOControl))
    }
}

@JvmInline
value class ActorId(val raw: String) {
    init {
        require(raw.isNotBlank() && raw.length <= 256 && raw.none(Char::isISOControl))
    }
}

@JvmInline
value class WeaponId(val raw: String) {
    init {
        require(raw.isNotBlank() && raw.length <= 256 && raw.none(Char::isISOControl))
    }
}

@JvmInline
value class SpellId(val raw: String) {
    init {
        require(raw.isNotBlank() && raw.length <= 256 && raw.none(Char::isISOControl))
    }
}

@JvmInline
value class CampaignId(val raw: String) {
    init {
        require(raw.isNotBlank() && raw.length <= 256 && raw.none(Char::isISOControl))
    }
}

@JvmInline
value class TurnId(val raw: String) {
    init {
        require(raw.isNotBlank() && raw.length <= 256 && raw.none(Char::isISOControl))
    }
}

@JvmInline
value class PartId(val raw: String) {
    init {
        require(raw.isNotBlank() && raw.length <= 256 && raw.none(Char::isISOControl))
    }
}

@JvmInline
value class MaterialId(val raw: String) {
    init {
        require(raw.isNotBlank() && raw.length <= 256 && raw.none(Char::isISOControl))
    }
}

@JvmInline
value class ItemUseId(val raw: String) {
    init {
        require(raw.isNotBlank() && raw.length <= 256 && raw.none(Char::isISOControl))
    }
}

@JvmInline
value class ActionId(val raw: String) {
    init {
        require(raw.isNotBlank() && raw.length <= 256 && raw.none(Char::isISOControl))
    }
}

@JvmInline
value class ModifierId(val raw: String) {
    init {
        require(raw.isNotBlank() && raw.length <= 256 && raw.none(Char::isISOControl))
    }
}

enum class ActionEconomy { ACTION, BONUS, REACTION, FREE, SPECIAL }
enum class RollKind { ATTACK, ABILITY_CHECK, SAVING_THROW, DEATH_SAVE, MALNUTRITION_SAVE, CONCENTRATION }
enum class DamageType { ACID, BLUDGEONING, COLD, FIRE, FORCE, LIGHTNING, NECROTIC, PIERCING, POISON, PSYCHIC, RADIANT, SLASHING, THUNDER }
enum class EquipSlot { MAIN_HAND, OFF_HAND, BODY, SHOULDERS, HEAD, FEET, FINGER, NECK }
enum class MagicNature { CONFIRMED_YES, CONFIRMED_NO, UNKNOWN, NOT_APPLICABLE }
enum class ActiveMagicState { ACTIVE, INACTIVE, UNKNOWN }

enum class WeaponMastery { CLEAVE, GRAZE, NICK, PUSH, SAP, SLOW, TOPPLE, VEX }

package ai.aetherion.domain

@JvmInline
value class Feet(val value: Int) {
    init {
        require(value >= 0)
    }
}

@JvmInline
value class Rounds(val value: Int) {
    init {
        require(value >= 0)
    }
}

@JvmInline
value class Hands(val value: Int) {
    init {
        require(value in 0..2)
    }
}

@JvmInline
value class DiceCount(val value: Int) {
    init {
        require(value > 0)
    }
}

@JvmInline
value class DieSides(val value: Int) {
    init {
        require(value in setOf(1, 4, 6, 8, 10, 12, 20, 100))
    }
}

@JvmInline
value class Charges(val value: Int) {
    init {
        require(value >= 0)
    }
}

@JvmInline
value class HitPoints(val value: Int) {
    init {
        require(value >= 0)
    }
}

@JvmInline
value class ArmorClass(val value: Int) {
    init {
        require(value >= 0)
    }
}

@JvmInline
value class DifficultyClass(val value: Int) {
    init {
        require(value >= 0)
    }
}

@JvmInline
value class SpellCircle(val value: Int) {
    init {
        require(value in 1..9)
    }
}

@JvmInline
value class SlotCount(val value: Int) {
    init {
        require(value >= 0)
    }
}

@JvmInline
value class CharacterLevel(val value: Int) {
    init {
        require(value in 1..20)
    }
}

@JvmInline
value class Pounds(val value: Double) {
    init {
        require(value.isFinite() && value >= 0.0)
    }
}

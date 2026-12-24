package ai.aetherion.domain

/** Server adjudication result. Public difficulty is independent of who can see the roll itself. */
data class RollRuling(val kind: RollKind, val dc: DifficultyClass?, val publicDifficulty: Boolean) {
    init {
        require(!publicDifficulty || dc != null)
    }
}

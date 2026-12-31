package ai.aetherion.ai

/**
 * Closed vocabulary shared by the activity decoder and the server's local walk proposal.
 * The model can identify a stated intent, never set the group's elapsed time or consent.
 * Timing belongs to the rules engine. A return must refer to a known path.
 */
enum class LocalWalkActivity(val returning: Boolean) {
    WALK(false),
    RETURN(true),
    WALK_SLOW(false),
    WALK_FAST(false),
    RETURN_SLOW(true),
    RETURN_FAST(true),
    ;

    companion object {
        private val byKey = entries.associateBy { it.name }

        /** Unknown and unoffered actions never become normal walks by default. */
        fun from(key: String): LocalWalkActivity? = byKey[key]

        /** Mention only offered keys. In particular a new district may have no path back yet. */
        internal fun guide(keys: Set<String>): String {
            val offered = entries.filter { it.name in keys }
            if (offered.isEmpty()) return ""
            return buildString {
                for (action in offered) {
                    val direction = if (action.returning) "назад, в reply ключ paths" else "в новое соседнее место, reply пуст"
                    appendLine("${action.name} — $direction.")
                }
                appendLine("Вся группа пешком. _SLOW — явно медленно, _FAST — явно быстро. Темп обычный или не указан — без суффикса.")
                appendLine("Вопрос о пути без решения идти — NONE. Риск, скрытность, дальний путь, разделение или спор о темпе — ASK.")
            }
        }
    }
}

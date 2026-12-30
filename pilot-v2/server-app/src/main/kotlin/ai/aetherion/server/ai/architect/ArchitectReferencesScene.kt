package ai.aetherion.server

import java.security.MessageDigest
import java.util.HexFormat

/** Only recognized impersonal scenery enters a seed, never raw player words, names, operation ids or attempt numbers. */
internal object ArchitectReferencesScene {
    private val features = mapOf(
        "river" to "рек(?:а|и|у|е|ой)|rivers?",
        "lake" to "оз[её]р[\\p{L}]*|lakes?",
        "ruins" to "руин[\\p{L}]*|ruins?",
        "fog" to "туман[\\p{L}]*|fog[\\p{L}]*",
        "rock" to "скал[\\p{L}]*|rocks?|cliffs?",
        "snow" to "снег[\\p{L}]*|снеж[\\p{L}]*|snow[\\p{L}]*",
        "rain" to "дожд[\\p{L}]*|rain[\\p{L}]*",
        "wind" to "ветер|ветр[\\p{L}]*|wind[\\p{L}]*",
        "fire" to "огонь|огн[\\p{L}]*|fire[\\p{L}]*",
        "bridge" to "мост(?:а|у|ом|е|ы|ов|ам|ами|ах)?|bridges?",
        "tower" to "башн[\\p{L}]*|towers?",
        "mine" to "рудник[\\p{L}]*|шахт[\\p{L}]*|mines?",
        "harbor" to "гаван[\\p{L}]*|пристан[\\p{L}]*|harbou?rs?",
        "garden" to "сад(?:а|у|ом|е|ы|ов|ам|ами|ах)?|gardens?",
        "night" to "ноч[\\p{L}]*|nights?",
        "dawn" to "рассвет[\\p{L}]*|dawn",
    ).mapValues { Regex("(?iuU)\\b(?:${it.value})\\b") }

    fun seed(premise: String, current: String, topics: List<ArchitectReferenceTopic>): String {
        val features = features.filterValues { it.containsMatchIn(premise) || it.containsMatchIn(current) }.keys
        return (features + topics.map { it.code }).sorted().joinToString("|")
    }

    fun rank(seed: String, id: String): String =
        HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest("$seed|$id".toByteArray(Charsets.UTF_8)))
}

package ai.aetherion.server

import ai.aetherion.domain.CatalogDomain

internal data class ArchitectReferenceTopic(val domain: CatalogDomain, val field: String, val code: String, val words: Regex)

/** Conservative topic recognition only. Genre and entity names never select mechanics. */
internal object ArchitectReferenceTopics {
    private val clauses = Regex("(?iuU)[,.!?;\\n]|\\b(?:а|но|but)\\b")
    private val negative = Regex(
        "(?iuU)\\b(?:(?:не|без|ни|нет|not|no|without|never)|(?:отказ|отверга|исключ|отмен|вычерк|reject|exclude|remove)[\\p{L}]*)\\b",
    )
    private val magic = Regex("(?iuU)\\b(?:маги[\\p{L}]*|magic[\\p{L}]*)\\b")
    private val topics = listOf(
        environment("forest", "лес(?:а|у|ом|е|ов|ам|ами|ах|н(?:ой|ая|ое|ые|ого|ому|ым|ом|ую|ыми|ых))?|forests?"),
        environment("desert", "пустын[\\p{L}]*|desert[\\p{L}]*"),
        environment("mountain", "гор[аеыу]|горах|горн[\\p{L}]*|mountain[\\p{L}]*"),
        environment("swamp", "болот[\\p{L}]*|swamp[\\p{L}]*"),
        environment("arctic", "аркти[\\p{L}]*|тундр[\\p{L}]*|arctic|tundra"),
        environment("coastal", "побереж[\\p{L}]*|прибреж[\\p{L}]*|coast[\\p{L}]*"),
        environment("underwater", "подвод[\\p{L}]*|underwater"),
        environment("underdark", "подзем[\\p{L}]*|пещер[\\p{L}]*|cave[\\p{L}]*|underdark"),
        environment("urban", "город[\\p{L}]*|urban|city"),
        environment("grassland", "степ[\\p{L}]*|равнин[\\p{L}]*|луг(?:а|у|ом|е|ов|ам|ами|ах)?|grassland[\\p{L}]*|prairie"),
        environment("hill", "холм[\\p{L}]*|hill[\\p{L}]*"),
        environment("freshwater", "оз[её]р[\\p{L}]*|рек(?:а|и|у|е|ой|ою|ам|ами|ах)|пресновод[\\p{L}]*|lakes?|rivers?|freshwater"),
        environment("aquatic", "океан[\\p{L}]*|мор(?:е|я|ю|ем|ей|ям|ями|ях)|ocean[\\p{L}]*|seas?|aquatic"),
        environment("planar", "межпланар[\\p{L}]*|инопланар[\\p{L}]*|планар[\\p{L}]*|planar"),
        gear("tool", "ремесл[\\p{L}]*|мастерск[\\p{L}]*|инструмент[\\p{L}]*|craft[\\p{L}]*|workshop|tools?"),
        gear("container", "склад[\\p{L}]*|контейнер[\\p{L}]*|container[\\p{L}]*|warehouse"),
        gear("vehicle", "транспорт[\\p{L}]*|повоз[\\p{L}]*|vehicle[\\p{L}]*|wagon[\\p{L}]*"),
        gear("mount", "ездов[\\p{L}]*|скакун[\\p{L}]*|mounts?|steeds?"),
        gear("adventuring_gear", "снаряжени[\\p{L}]*|экспедици[\\p{L}]*|expedition[\\p{L}]*|gear"),
        gear("consumable", "расходник[\\p{L}]*|consumables?"),
        school("illusion", "иллюз[\\p{L}]*|illusion[\\p{L}]*"),
        school("necromancy", "некромант[\\p{L}]*|некроманти[\\p{L}]*|necroman[\\p{L}]*"),
        school("divination", "прорицан[\\p{L}]*|divination"),
        school("abjuration", "школ[\\p{L}]*\\s+ограждени[\\p{L}]*|abjuration"),
        school("transmutation", "школ[\\p{L}]*\\s+преобразовани[\\p{L}]*|transmutation"),
        school("conjuration", "школ[\\p{L}]*\\s+вызов[\\p{L}]*|conjuration"),
        school("enchantment", "школ[\\p{L}]*\\s+очаровани[\\p{L}]*|enchantment"),
        school("evocation", "школ[\\p{L}]*\\s+воплощени[\\p{L}]*|evocation"),
    )
    private val schools = topics.filter { it.domain == CatalogDomain.SPELL }

    fun select(premise: String, current: String): List<ArchitectReferenceTopic> {
        val earlier = recognize(premise)
        val latest = recognize(current)
        val rejected = earlier.second + latest.second
        return topics.map { it.field }.distinct().flatMap { field ->
            val fresh = latest.first.filter { it.field == field }
            (fresh.ifEmpty { earlier.first.filter { it.field == field } }).filterNot { it in rejected }
        }
    }

    private fun recognize(text: String): Pair<Set<ArchitectReferenceTopic>, Set<ArchitectReferenceTopic>> {
        val accepted = mutableSetOf<ArchitectReferenceTopic>()
        val rejected = mutableSetOf<ArchitectReferenceTopic>()
        clauses.split(text).forEach { clause ->
            val (included, excluded) = recognizeClause(clause)
            accepted.addAll(included)
            rejected.addAll(excluded)
        }
        return accepted to rejected
    }

    private fun recognizeClause(clause: String): Pair<List<ArchitectReferenceTopic>, List<ArchitectReferenceTopic>> {
        val matches = topics.filter { it.words.containsMatchIn(clause) }
        val denial = negative.find(clause) ?: return matches to emptyList()
        val before = beforeExclusion(matches, clause, denial)
        val rejected = matches - before.toSet()
        return before to if (magic.containsMatchIn(clause)) rejected + schools else rejected
    }

    private fun beforeExclusion(
        matches: List<ArchitectReferenceTopic>,
        clause: String,
        denial: MatchResult,
    ): List<ArchitectReferenceTopic> {
        if (denial.value.lowercase() !in setOf("без", "without")) return emptyList()
        return matches.filter { requireNotNull(it.words.find(clause)).range.first < denial.range.first }
    }

    private fun environment(code: String, words: String) = topic(CatalogDomain.MONSTER, "environment", "env:$code", words)

    private fun gear(code: String, words: String) = topic(CatalogDomain.GEAR, "category", "gear:$code", words)

    private fun school(code: String, words: String) = topic(CatalogDomain.SPELL, "spell_school", "school:$code", words)

    private fun topic(domain: CatalogDomain, field: String, code: String, words: String) =
        ArchitectReferenceTopic(domain, field, code, Regex("(?iuU)\\b(?:$words)\\b"))
}

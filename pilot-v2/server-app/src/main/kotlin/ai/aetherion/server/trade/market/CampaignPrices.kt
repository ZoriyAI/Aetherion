package ai.aetherion.server

import java.text.Normalizer

// Detect common, explicit amounts in fiction. Never use a number extracted from prose for a transaction.
private const val QUANTITY = """(?:\d+|один|одна|одну|два|две|три|четыре|пять|десять|сто)"""
private const val METAL = """(?:золот|серебрян|медн)(?:ой|ых|ую|ые|ая|ый)"""
private const val COIN = """(?:монет\p{L}*|зм|gp|sp|cp|gold|silver|copper)"""
private val statedMoney = Regex("""(?iU)\b$QUANTITY\s*(?:$COIN\b|$METAL\b(?=\s*(?:$|\p{P}|монет|за\b|и\b|в\b|на\b)))""")

internal fun monetaryTerms(text: String): Set<String> {
    val normalized = Normalizer.normalize(text, Normalizer.Form.NFKC).lowercase()
    return statedMoney.findAll(normalized).map { it.value.filterNot(Char::isWhitespace) }.toSet()
}

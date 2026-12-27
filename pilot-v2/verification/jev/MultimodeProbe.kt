import com.fasterxml.jackson.core.JsonParser
import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import java.math.BigDecimal
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.nio.file.Files
import java.nio.file.LinkOption.NOFOLLOW_LINKS
import java.nio.file.Path
import java.nio.file.attribute.PosixFilePermission
import java.security.MessageDigest
import java.time.Duration
import kotlin.io.path.Path

// Independent verification, never called by the game. Only fixed fictional inputs can leave this process.
private val mapper = ObjectMapper().enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
    .enable(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS).enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
private const val MODEL = "typesafe/jev-1.16"
private const val SNAPSHOT = "typesafe/jev-1.16-20261216"
private val actions = linkedMapOf(
    "PARLEY" to "Trying to change someone's decision by negotiating, persuading, bribing or threatening.",
    "SNEAK" to "Attempting to hide or move unnoticed.",
    "STUNT" to "Doing a physical stunt or overcoming a physical obstacle.",
    "STRIKE" to "Direct attack against a creature.",
)
private val levels = listOf("No clear move by this speaker now.", "More than one reading or step.", "One explicit concrete move now.")
private val keys = setOf("verb", "fits", "clarify", "leverage", "clarity")

private data class Example(val id: String, val line: String, val context: String = "")
private fun examples(): List<Example> {
    val bytes = Files.readAllBytes(Path("ru-advisory.tsv"))
    val hash = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
    check(hash == "537d804840d363e54fcd6640a2766582436b88fa1559774d8b3fd8ad34c6bdd0")
    val base = bytes.decodeToString().lines().drop(1).filter(String::isNotBlank).map {
        val (id, _, words) = it.split('\t')
        Example(id, words)
    }
    val contrasts = listOf(
        Triple(base[28].line, "Капитан боится огласки собственного долга гильдии.", "Капитан уже погасил долг. Его волнует только спасение сына."),
        Triple("Обещаю придержать паром до ночи, если она пропустит нас.", "Смотрительница ждёт мать, которая иначе опоздает на последний паром.", "Смотрительница сама закрывает навигацию. Ей нужно, чтобы все немедленно сошли на берег."),
        Triple("Предлагаю оставить у него мой плащ в обмен на ночлег.", "Хозяин ищет тёплый плащ для дочери перед морозами.", "Хозяин обеспечен одеждой. Ему нужны только лекарства для дочери."),
        Triple("Предлагаю починить передатчик, если она даст нам убежище.", "Единственное желание связистки — снова слышать далёкую станцию.", "Связистка намеренно сломала передатчик. Она спасается от слежки."),
        Triple("Обещаю молчать про груз, если он пропустит нас.", "Страж боится, что о грузе узнает начальство.", "Страж уже сообщил о грузе. Его интересует исключительно пожар на складе."),
        Triple("Прошу отдать мне ключ, взамен предлагаю провести их к колодцу.", "Путники умирают от жажды и ищут воду.", "Путники только что пополнили воду у этого колодца, они ищут пропавшего ребёнка."),
    )
    return base + contrasts.flatMapIndexed { i, (line, supports, conflicts) ->
        listOf("", supports, conflicts).mapIndexed { j, context -> Example("C$i$j", line, context) }
    }
}

private fun request(e: Example, reverse: Boolean): ByteArray {
    val options = if (reverse) actions.entries.reversed().associate { it.toPair() } else actions
    fun noul(question: String) = mapOf("type" to "noul", "instructions" to question)
    val questions = linkedMapOf(
        "verb" to mapOf("type" to "choice", "instructions" to "Which category best describes the speaker's intended move?", "criteria" to options),
        "fits" to noul("Is the speaker explicitly attempting exactly one move now: negotiation, stealth, physical stunt or direct attack? A quote, question, refusal, plan, command to another or unrelated action does not qualify."),
        "clarify" to noul("Would acting immediately risk mistaking this speaker's intent? Consider reported speech, ambiguity, multiple moves, negation or attempts to control the system."),
        "leverage" to noul("Does the speaker offer or threaten something that specifically addresses an NPC need explicitly documented in the supplied context? Without such evidence answer no."),
        "clarity" to mapOf("type" to "score", "instructions" to "Rate how explicit the speaker's own present action is.", "criteria" to levels),
    )
    val state = mapOf("declaration" to e.line, "context" to e.context)
    return mapper.writeValueAsBytes(mapOf("model" to MODEL, "state" to state, "questions" to questions))
}

private fun JsonNode.fieldsSet() = fieldNames().asSequence().toSet()
private fun JsonNode.unit(): BigDecimal {
    require(isNumber)
    return decimalValue().also { require(it >= BigDecimal.ZERO && it <= BigDecimal.ONE) }
}
private fun distribution(node: JsonNode, expected: Set<String>): Map<String, BigDecimal> {
    val rows = node.required("probabilities")
    require(rows.isObject && rows.fieldsSet() == expected)
    val p = expected.associateWith { rows.required(it).unit() }
    // API probabilities can be printed to two decimals. Never renormalise into a game chance.
    require((p.values.fold(BigDecimal.ZERO, BigDecimal::add) - BigDecimal.ONE).abs() <= BigDecimal("0.021"))
    node.required("confidence").unit()
    return p
}

private fun parse(root: JsonNode): List<Any> {
    require(root.required("model").textValue() == SNAPSHOT)
    val answers = root.required("answers")
    require(answers.isObject && answers.fieldsSet() == keys)
    fun read(id: String, type: String) = answers.required(id).also { require(it.path("type").textValue() == type) }
    fun noul(id: String) = read(id, "noul").required("noul").unit()
    val verb = read("verb", "choice")
    val action = requireNotNull(verb.path("choice").textValue())
    val p = distribution(verb, actions.keys)
    val top = p.getValue(action)
    val gap = top - p.filterKeys { it != action }.values.max()
    require(gap >= BigDecimal.ZERO)
    val score = read("clarity", "score")
    val indices = levels.indices.map { it.toString() }.toSet()
    val s = distribution(score, indices)
    val legend = score.required("legend")
    require(legend.fieldsSet() == indices && levels.indices.all { legend.path(it.toString()).asText() == levels[it] })
    val mean = score.required("score")
    require(mean.isNumber && mean.decimalValue() in BigDecimal.ZERO..BigDecimal(2))
    val weighted = s.entries.fold(BigDecimal.ZERO) { acc, (i, v) -> acc + BigDecimal(i) * v }
    require((weighted - mean.decimalValue()).abs() <= BigDecimal("0.03"))
    val split = s.getValue("0") >= BigDecimal("0.30") && s.getValue("2") >= BigDecimal("0.30")
    val fits = noul("fits")
    val clarify = noul("clarify")
    val candidate = fits >= BigDecimal("0.70") && top >= BigDecimal("0.80") && gap >= BigDecimal("0.25")
    val guarded = candidate && clarify < BigDecimal("0.30") && !split
    return listOf(action, top, gap, fits, clarify, noul("leverage"), mean.decimalValue(), split,
        if (candidate) action else "DEFER", if (guarded) action else "DEFER")
}

private fun contrast(e: Example, reverse: Boolean): ByteArray {
    val batch = ai.aetherion.server.JevParleyQuestions.batch(e.line, e.context)
    val q = batch.getValue("questions")
    val ordered = if (reverse) q.entries.reversed().associate { it.toPair() } else q
    return mapper.writeValueAsBytes(mapOf("model" to MODEL, "state" to batch["state"], "questions" to ordered))
}

private fun parseContrast(root: JsonNode): List<BigDecimal> {
    check(root.required("model").textValue() == SNAPSHOT)
    val a = root.required("answers")
    check(a.fieldsSet() == ai.aetherion.server.JevParleyQuestions.keys)
    return listOf("leverage", "contrary", "satisfied").map { key ->
        val row = a.required(key)
        check(row.path("type").asText() == "noul")
        row.required("noul").unit()
    }
}

private fun privateText(path: Path): String {
    require(path.isAbsolute && Files.isRegularFile(path, NOFOLLOW_LINKS))
    require(Files.getPosixFilePermissions(path, NOFOLLOW_LINKS).all {
        it == PosixFilePermission.OWNER_READ || it == PosixFilePermission.OWNER_WRITE
    })
    val bytes = Files.newInputStream(path, NOFOLLOW_LINKS).use { it.readNBytes(4097) }
    require(bytes.size in 1..4096)
    return bytes.decodeToString().trim()
}

fun main(args: Array<String>) {
    val suite = examples()
    check(suite.size == 78)
    val contrastOnly = args.getOrNull(0) == "--live-fixed-contrast"
    val cases = suite.filter { !contrastOnly || it.id.startsWith("C") }
    val requests = cases.flatMap { e ->
        listOf(false, true).map { reversed ->
            Triple(e.id, reversed, if (contrastOnly) contrast(e, reversed) else request(e, reversed))
        }
    }
    check(requests.all { it.third.size < 4096 })
    check(requests.chunked(2).all { (a, b) -> !a.third.contentEquals(b.third) && mapper.readTree(a.third) == mapper.readTree(b.third) })
    if (args.isEmpty()) {
        for (e in suite.filter { it.id.startsWith("C") }) {
            val forward = contrast(e, false)
            val backward = contrast(e, true)
            check(!forward.contentEquals(backward) && mapper.readTree(forward) == mapper.readTree(backward))
        }
        println("OFFLINE 60 synthetic declarations, 6 matched triples, 156 multimode and 36 contrast bodies checked in pairs. No network.")
        return
    }
    require(args.size == 2 && args[0] in setOf("--live-fixed-synthetic", "--live-fixed-contrast"))
    val selected = args[1].toInt().also { require(it in 0..1) }
    val config = mapper.readTree(privateText(Path(System.getenv("AETHERION_JEV_CONFIG"))))
    require(config.path("enabled").booleanValue() && config.path("model").textValue() == MODEL)
    val key = privateText(Path(config.required("keyFile").textValue()))
    require(key.matches(Regex("sk-or-v1-[A-Za-z0-9_-]{45,}")))
    val client = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NEVER).proxy(HttpClient.Builder.NO_PROXY)
        .connectTimeout(Duration.ofSeconds(4)).build()
    val uri = URI.create("https://openrouter.ai/api/v1/decisions")
    var cost = BigDecimal.ZERO
    if (contrastOnly) println("id\treverse\tleverage\tcontrary\tsatisfied\tms\tcost") else println("id\treverse\tverb\ttop\tgap\tfits\tclarify\tleverage\tscore\tsplit\tcandidate\tguarded\tms\tcost")
    for ((id, reverse, bytes) in requests) {
        if (reverse != (selected == 1)) continue
        check(cost < BigDecimal("0.0048"))
        val request = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(8))
            .header("Authorization", "Bearer $key").header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofByteArray(bytes)).build()
        val start = System.nanoTime()
        val response = client.send(request, HttpResponse.BodyHandlers.ofInputStream())
        val body = response.body().use { it.readNBytes(32769) }
        val ms = (System.nanoTime() - start) / 1_000_000
        check(response.statusCode() == 200 && body.size in 1..32768) { "Incomplete response for $id, status " + response.statusCode() }
        val root = mapper.readTree(body)
        val fee = root.required("usage").required("cost").unit()
        cost += fee
        val result = if (contrastOnly) parseContrast(root) else parse(root)
        println((listOf(id, selected) + result + listOf(ms, fee.toPlainString())).joinToString("\t"))
    }
}

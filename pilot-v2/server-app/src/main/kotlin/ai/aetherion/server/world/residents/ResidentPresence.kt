package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import com.fasterxml.jackson.databind.JsonNode

/**
 * A public combat observation outranks an opening scene. [SceneResidents] still owns availability.
 * This policy neither assigns a target by mention nor decides whether a downed person is dead.
 * Only an unambiguous vocative with speech alone can be answered locally. [AddressedSpeechIntent]
 * reviews FREE once; PLAY and doubt retain ordinary adjudication, including checking or aiding the resident.
 */
internal object ResidentPresence {
    fun answer(state: CampaignSessionV2, line: HeroLine, director: StoryPort): Narration? {
        if (line.thread != null || !state.residents.hasDown()) return null
        val residents = state.residents
        val story = state.base.story
        val target = residents.directListener(story.world, line.words) ?: return null
        if (target in residents.available() || target in residents.namesakes(story.group, story.world)) return null
        val name = residents.person(target, story.world)
        if (line.kind == MoveKind.FREE) {
            val wordsOnly = AddressedSpeechIntent.wordsOnly(mapOf("current" to line.words, "resident" to name), director)
            if (!wordsOnly) return null
        }
        val text = if (story.group.worldTerms?.locale == "EN") {
            "$name is down and cannot answer. You can check on them or address someone else."
        } else {
            "$name сейчас не может ответить после боя. Можно проверить состояние жителя или обратиться к кому-то ещё."
        }
        return Narration(NarrationKind.ANSWER, text, "")
    }

    /** Keep suggestions and failed drafts out of the journal, including on a failed second attempt. */
    fun notice(english: Boolean): Narration {
        val text = if (english) {
            "The GM contradicted the combat result. The move was not played. You can try again."
        } else {
            "Слова ведущего разошлись с итогом боя. Ход не сыгран. Можно повторить попытку."
        }
        return Narration(NarrationKind.ANSWER, text, "")
    }
}

/**
 * Detects explicit labels and affirmative present/past actions in fresh RU/EN prose.
 * Quoted text and clauses introduced as memories are not fresh actions; a label outside a
 * quotation still identifies a new speaker. This bounded check does not infer world effects.
 */
internal class DownedNarration(data: JsonNode) {
    private val names = data.path("people").filter { it.path("down").booleanValue() }
        .mapNotNull { it.path("person").textValue() }
        .filterNot { person -> data.path("residentNamesakes").any { it.textValue() == person } }
        .map { Regex.escape(SceneResidents.normalizeName(it)) }

    private val subject = if (names.isEmpty()) {
        null
    } else {
        Regex(
            """(?:^|[.!?…;—–]\s*|,\s+(?:и|но|а|and|but)\s+)""" +
                """(?:(?:поверженный|лежащий|downed|fallen)\s+)?(?:${names.joinToString("|")})$PREDICATE""",
            RegexOption.IGNORE_CASE,
        )
    }

    fun contradicts(text: String): Boolean = subject?.containsMatchIn(SceneResidents.normalizeName(QUOTATION.replace(text, " "))) == true

    private companion object {
        val QUOTATION = Regex("«[^»]*»|“[^”]*”|\"[^\"]*\"")
        const val PREDICATE =
            """(?:\s*:|\s+(?:(?:теперь|снова|сразу|молча|тихо|медленно|now|quietly|silently|slowly)\s+){0,2}""" +
                """(?:говорит|сказал[аи]?|отвечает|ответил[аи]?|шепчет|кричит|просит|обещает|соглашается|прекращает сопротивление|""" +
                """вста[её]т|поднимается|отходит|уходит|отступает|открывает|выпускает|отпускает|""" +
                """нападает|атакует|оживает|умирает|says|said|asks|repl(?:ies|ied)|answers?|answered|calls|whispers|promises|""" +
                """agrees|stands up|stood up|rises|rose|steps|walk(?:s|ed)|leaves|left|retreats|opens|releases|attacks|revives|dies)(?![\p{L}\p{N}_]))"""
    }
}

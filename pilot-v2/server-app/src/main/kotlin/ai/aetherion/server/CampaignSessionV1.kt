package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import ai.aetherion.rules.HeroArmorTable
import com.fasterxml.jackson.annotation.JsonIgnore

internal enum class CampaignPhase { DRAFT, REJECTED, PLAY, HANDOFF }

@JvmRecord
internal data class CampaignSessionV1(
    val story: Evening,
    val phase: CampaignPhase,
    val active: String,
    val previous: List<WorldDraft>,
    val answer: Narration?,
    val pending: HeroLine?,
    val receipts: List<String>,
    val lastDigest: String,
    val sheets: Map<String, CharacterSheetInput>,
    val plan: CampaignCheck?,
    val lastRoll: CampaignRoll?,
) {
    @get:JsonIgnore
    val revision get() = receipts.size.toLong()
    init {
        require(story.group.heroes.any { it.seat == active })
        if (phase == CampaignPhase.DRAFT || phase == CampaignPhase.REJECTED) {
            require(active == story.group.starter && story.history.isEmpty())
        } else {
            require(previous.isEmpty())
        }
        require(pending == null || pending.seat == active && phase == CampaignPhase.PLAY)
        require(plan == null || pending?.kind == MoveKind.FREE && active in sheets)
        require(sheets.keys.all { seat -> story.group.heroes.any { it.seat == seat } })
        require(receipts.size == receipts.toSet().size)
    }

    fun activeSheet(table: HeroArmorTable, gain: LevelGain? = null) =
        sheets[active]?.build(story.group.heroes.single { it.seat == active }, table, gain = gain)

    fun publicView(table: HeroArmorTable, gain: LevelGain? = null): Map<String, Any?> = buildMap {
        put("revision", revision)
        put("phase", phase)
        put("seat", active)
        if (phase == CampaignPhase.HANDOFF) return@buildMap
        put("company", story.group)
        if (phase == CampaignPhase.REJECTED) return@buildMap
        put("world", story.world)
        if (phase == CampaignPhase.DRAFT) {
            put("canUndo", previous.isNotEmpty())
            return@buildMap
        }
        put("decisions", story.progress())
        put("recent", story.history.takeLast(6))
        put("answer", if (pending == null) answer else unresolvedRule(answer, plan))
        ExactRule.translation(answer)?.let { put("ruleAnswer", it) }
        put("pending", pending)
        val input = sheets[active]
        val style = activeSheet(table, gain)?.fightingStyle
        put("sheet", input?.let { if (style == it.fightingStyle) it else it.copy(fightingStyle = style) })
        put(
            "stats",
            activeSheet(table, gain)?.let {
                mapOf(
                    "hp" to it.maximumHp.value,
                    "ac" to it.armorClass.value,
                    "proficiency" to it.proficiencyBonus,
                )
            },
        )
        put("plan", plan)
        put("lastRoll", lastRoll)
    }

    fun respond(line: HeroLine, director: StoryPort, context: String, narration: Narration): CampaignSessionV1 {
        require(phase == CampaignPhase.PLAY && line.seat == active)
        require(plan == null || line.kind == MoveKind.QUESTION)
        if (line.kind == MoveKind.QUESTION) {
            require(narration.kind != NarrationKind.SCENE)
            return copy(answer = narration)
        }
        if (narration.kind == NarrationKind.SCENE) {
            val next = story.copy(history = story.history + Exchange(line, narration))
            return copy(story = next, answer = narration, pending = null, plan = null, lastRoll = null)
        }
        if (line.thread != null) throw StorageFailure.Unavailable("Expected a scene for a confirmed decision", UnrecordedDecision())
        return suspendMove(line, director, context, narration)
    }

    private fun suspendMove(line: HeroLine, director: StoryPort, context: String, narration: Narration): CampaignSessionV1 {
        val proposed = if (narration.kind == NarrationKind.RULE && line.kind == MoveKind.FREE && active in sheets) {
            CampaignCheck.propose(director, context)
        } else {
            null
        }
        return copy(answer = unresolvedRule(narration, proposed), pending = line, plan = proposed, lastRoll = null)
    }

    // RULE only asks the engine to adjudicate. Neither the live proposal nor an older saved one is an outcome.
    private fun unresolvedRule(proposal: Narration?, check: CampaignCheck?): Narration? {
        if (proposal?.kind != NarrationKind.RULE) return proposal
        val english = story.group.worldTerms?.locale == "EN"
        val reply = when {
            check != null && english -> "The outcome depends on the roll. Check what is at stake before you roll."
            check != null -> "Исход решит бросок. Сначала посмотрите, что произойдёт при успехе и при неудаче."
            english -> "I cannot resolve this yet. What is the first thing your hero tries, and how?"
            else -> "Пока неясно, как разрешить этот ход. Что ваш герой пробует сделать первым и каким способом?"
        }
        return proposal.copy(reply = reply)
    }

    companion object {
        fun draft(group: Company, director: StoryPort): CampaignSessionV1 {
            val proposal = director.propose(StoryRole.ARCHITECT, trialJson.writeValueAsString(group))
            return initial(group, decodeStory(proposal, Setting::class.java))
        }

        fun initial(group: Company, world: Setting): CampaignSessionV1 {
            val draft = Evening(group, world, emptyList())
            return CampaignSessionV1(
                draft, CampaignPhase.DRAFT, group.starter, emptyList(), null, null, emptyList(), "", emptyMap(), null, null,
            )
        }
    }
}

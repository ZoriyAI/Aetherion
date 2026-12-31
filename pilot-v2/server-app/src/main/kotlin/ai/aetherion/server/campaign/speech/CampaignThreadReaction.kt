package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode

/** A personal decision can prompt an observation. It never authorizes narration for the roster. */
internal object CampaignThreadReaction {
    /** Public combat state constrains the GM only when someone is down; other context stays narrow. */
    fun context(state: CampaignSessionV2, line: HeroLine): String {
        val world = state.base.story.world
        val subject = when (requireNotNull(line.thread)) {
            ThreadName.CENTRAL -> world.central
            ThreadName.SIDE -> world.side
        }
        val scene = trialJson.createObjectNode()
        scene.set<JsonNode>("current", trialJson.valueToTree(line))
        scene.putObject("world").put("place", world.place).put("opening", world.opening).put("subject", subject)
        val observations = state.withPublicHistory(omitRemarks = true).base.story.history
            .takeLast(4).takeLastWhile { it.hero.thread != null && it.gm.kind == NarrationKind.SCENE }
            .map { mapOf("reply" to it.gm.reply, "development" to it.gm.development) }
        if (observations.isNotEmpty()) scene.set<JsonNode>("priorObservations", trialJson.valueToTree(observations))
        state.base.story.group.worldTerms?.let { scene.put("locale", it.locale) }
        scene.put("restMinutesElapsed", state.minute)
        state.includeLocalChange(scene)
        if (state.residents.hasDown()) state.includeResidents(scene)
        return scene.toString()
    }

    fun validate(line: HeroLine, group: Company, proposal: Narration) {
        if (line.thread == null) return
        require(proposal.kind == NarrationKind.SCENE)
        require(!PlayerNarrationGuard.authorsAction(proposal))
        val text = SceneResidents.normalizeName(proposal.reply + " " + proposal.development)
        for (hero in group.heroes) {
            val literal = Regex.escape(SceneResidents.normalizeName(hero.character))
            val name = Regex("(?<![\\p{L}\\p{N}_])$literal(?![\\p{L}\\p{N}_])", RegexOption.IGNORE_CASE)
            require(!name.containsMatchIn(text))
        }
    }
}

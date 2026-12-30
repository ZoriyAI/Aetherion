package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.configuredLocalStoryPort
import ai.aetherion.catalog.SqliteCampaignStorageAdapter
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.CampaignCatalogPin
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.StorageFailure
import ai.aetherion.rules.DicePort
import com.fasterxml.jackson.core.JsonProcessingException
import com.fasterxml.jackson.databind.node.ObjectNode
import java.nio.file.Files
import java.nio.file.Path
import java.security.SecureRandom

internal fun campaignConsole(args: Array<String>) {
    println(campaignResponse(args, System.`in`.readNBytes(REQUEST_LIMIT + 1)))
}

internal fun campaignResponse(args: Array<String>, content: ByteArray): String {
    val envelope = try {
        require(args.size == 3)
        require(content.size in 2..REQUEST_LIMIT)
        val tree = trialJson.readTree(content)
        require(tree is ObjectNode)
        val gameId = tree.remove("gameId")?.let {
            require(it.isTextual && it.textValue().matches(Regex("[a-f0-9]{32}")))
            it.textValue()
        }
        val read = CampaignRead.parse(tree, gameId)
        val cmd = if (read != null) null else trialJson.treeToValue(tree, CampaignCommand::class.java)
        val directory = Files.createDirectories(Path.of(args[2]))
        campaignRequest(Path.of(args[1]), directory, cmd, gameId, read)
    } catch (_: StorageFailure.Conflict) {
        errorResponse(409)
    } catch (_: JsonProcessingException) {
        errorResponse(400)
    } catch (_: IllegalArgumentException) {
        errorResponse(400)
    } catch (_: Exception) {
        errorResponse(503)
    }
    return trialJson.writeValueAsString(envelope)
}

private fun errorResponse(code: Int) = mapOf("status" to code, "view" to null)

private fun campaignRequest(
    file: Path,
    directory: Path,
    command: CampaignCommand?,
    gameId: String?,
    read: CampaignRead?,
): Map<String, Any?> {
    val id = CampaignId("table")
    val random = SecureRandom()
    val dice = DicePort { random.nextInt(it.value) + 1 }
    return SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
        val local = localStory()
        val director = campaignDirector(KnowledgeDirector(local, catalog, file), command?.verb)
        val plan = command?.verb in setOf(CampaignVerb.CREATE, CampaignVerb.EDIT) && System.getenv("AETHERION_OPENING_ROSTER") == "1"
        val model = if (plan) OpeningRosterDirector(local, director) else director
        val pin = CampaignCatalogPin(catalog.identity.snapshotSha256, catalog.identity.registrySha256)
        SqliteCampaignStorageAdapter(directory.resolve("campaign.sqlite"), directory.resolve("backups")).use { storage ->
            val current = storage.gameId(id)
            verifyGame(gameId, current)
            val recall = gameRecall(directory, current)
            val audit = architectJournal(directory, command, current)
            val turns = TurnDispatcher(storage, pin, model, catalog, dice, recall, audit)
            val view = turns.handle(id, command, read)
            val latest = storage.gameId(id)
            verifyGame(gameId.takeIf { read != null }, latest)
            response(referenceView(view, catalog), latest)
        }
    }
}

// Legacy saves have no durable identity until their first committed migration.
private fun gameRecall(directory: Path, gameId: String?): EpisodeRecall? {
    if (gameId == null || System.getenv("AETHERION_RECALL") == "0") return null
    val index = LocalEpisodeRecall(directory)
    val scope = CampaignId(gameId)
    return EpisodeRecall { _, line, publicHistory -> index.search(scope, line, publicHistory) }
}

private fun verifyGame(requested: String?, current: String?) {
    if (requested != null && current != requested) throw StorageFailure.Conflict("Wrong campaign")
}

private fun response(view: Map<String, Any?>?, gameId: String?) = buildMap<String, Any?> {
    put("status", 200)
    put("view", view)
    if (view != null && gameId != null) put("gameId", gameId)
}

private fun localStory(): StoryPort {
    val port = configuredLocalStoryPort()
    return StoryPort { role, context ->
        try {
            port.propose(role, context)
        } catch (invalid: ai.aetherion.ai.MissingResidentRoles) {
            // The Architect can regenerate an incomplete cast. A network failure has no draft to correct.
            throw invalid
        } catch (failure: Exception) {
            throw StorageFailure.Unavailable("Story service unavailable", failure)
        }
    }
}

private fun TurnDispatcher.handle(id: CampaignId, command: CampaignCommand?, query: CampaignRead?) =
    if (query != null) read(id, query.page, query.speech) else dispatch(id, requireNotNull(command))

private data class CampaignRead(val page: PersonalPageRequest? = null, val speech: CampaignCommand? = null) {
    companion object {
        fun parse(body: ObjectNode, gameId: String?): CampaignRead? {
            if (body.isEmpty) return CampaignRead()
            if (!body.has("checkSpeech")) return PersonalPageRequest.parse(body, gameId)?.let { CampaignRead(page = it) }
            val candidate = body.path("checkSpeech")
            require(gameId != null && body.size() == 1 && candidate.isObject)
            val speech = trialJson.treeToValue(candidate, CampaignCommand::class.java)
            require(speech.verb == CampaignVerb.SPEAK)
            return CampaignRead(speech = speech)
        }
    }
}

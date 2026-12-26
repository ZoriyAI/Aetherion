package ai.aetherion.server

import ai.aetherion.ai.LocalStoryAdapter
import ai.aetherion.ai.StoryPort
import ai.aetherion.catalog.SqliteCampaignStorageAdapter
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.CampaignCatalogPin
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.StorageFailure
import ai.aetherion.rules.DicePort
import com.fasterxml.jackson.core.JsonProcessingException
import java.nio.file.Files
import java.nio.file.Path
import java.security.SecureRandom

internal fun campaignConsole(args: Array<String>) {
    val envelope = try {
        require(args.size == 3)
        val content = System.`in`.readNBytes(16385)
        require(content.size in 2..16384)
        val tree = trialJson.readTree(content)
        require(tree.isObject)
        val cmd = if (tree.isEmpty) null else trialJson.treeToValue(tree, CampaignCommand::class.java)
        val directory = Files.createDirectories(Path.of(args[2]))
        mapOf("status" to 200, "view" to campaignRequest(Path.of(args[1]), directory, cmd))
    } catch (_: StorageFailure.Conflict) {
        errorResponse(409)
    } catch (_: JsonProcessingException) {
        errorResponse(400)
    } catch (_: IllegalArgumentException) {
        errorResponse(400)
    } catch (_: Exception) {
        errorResponse(503)
    }
    println(trialJson.writeValueAsString(envelope))
}

private fun errorResponse(code: Int) = mapOf("status" to code, "view" to null)

private fun campaignRequest(file: Path, directory: Path, command: CampaignCommand?): Map<String, Any?>? {
    val id = CampaignId("table")
    val random = SecureRandom()
    val dice = DicePort { random.nextInt(it.value) + 1 }
    val recall = if (System.getenv("AETHERION_RECALL") == "0") null else LocalEpisodeRecall(directory)
    val model = StoryPort(::requestStory)
    return SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
        val pin = CampaignCatalogPin(catalog.identity.snapshotSha256, catalog.identity.registrySha256)
        SqliteCampaignStorageAdapter(directory.resolve("campaign.sqlite"), directory.resolve("backups")).use { storage ->
            val turns = TurnDispatcher(storage, pin, model, catalog, dice, recall)
            turns.handle(id, command)
        }
    }
}

private fun requestStory(role: ai.aetherion.ai.StoryRole, context: String): String = try {
    LocalStoryAdapter().propose(role, context)
} catch (failure: Exception) {
    throw StorageFailure.Unavailable("Story service unavailable", failure)
}

private fun TurnDispatcher.handle(id: CampaignId, command: CampaignCommand?) = if (command == null) read(id) else dispatch(id, command)

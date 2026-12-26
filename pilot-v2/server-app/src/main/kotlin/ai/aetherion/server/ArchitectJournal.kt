package ai.aetherion.server

import java.nio.file.Files
import java.nio.file.LinkOption
import java.nio.file.Path
import java.nio.file.StandardOpenOption
import java.time.Instant
import java.util.UUID

/** Diagnostics survive a rejected proposal without becoming part of the fiction or the phone view. */
internal fun architectJournal(directory: Path, command: CampaignCommand?, currentGame: String?): DraftAudit {
    if (command == null || command.verb !in setOf(CampaignVerb.CREATE, CampaignVerb.EDIT)) return DraftAudit.NONE
    val file = directory.resolve("architect-attempts.jsonl")
    val run = UUID.randomUUID().toString()
    return DraftAudit { attempt, status, reason ->
        val entry = buildMap {
            put("timeUtc", Instant.now().toString())
            put("run", run)
            put("operation", command.operation)
            put("verb", command.verb.name)
            put("expectedRevision", command.expected)
            if (currentGame != null) put("gameId", currentGame)
            put("attempt", attempt)
            put("status", status.name)
            if (reason != null) put("reason", reason)
        }
        Files.writeString(
            file,
            trialJson.writeValueAsString(entry) + "\n",
            StandardOpenOption.CREATE,
            StandardOpenOption.APPEND,
            LinkOption.NOFOLLOW_LINKS,
        )
    }
}

package ai.aetherion.server

import ai.aetherion.domain.CampaignId
import java.nio.file.Files
import java.nio.file.Path

/** Trusted bridge only. The LAN adapter supplies a pinned file and owns the short-lived handoff keys. */
internal fun phoneConsole(args: Array<String>) {
    require(args.size in 5..7)
    val path = Path.of(args[3])
    require(Files.size(path) in 1..65536)
    val table = trialJson.readValue(Files.readString(path), PhoneTable::class.java)
    withPassage(args) { trial, store ->
        val id = CampaignId(table.id)
        if (args[4] == "init" && store.load(id) == null) trial.start(id, table.passage)
        val phone = PhonePassage(trial, table)
        val result = when (args[4]) {
            "init", "status" -> {
                require(args.size == 5)
                snapshotJson.writeValueAsString(phone.resume())
            }
            "reveal" -> {
                require(args.size == 6)
                snapshotJson.writeValueAsString(phone.reveal(args[5].toLong()))
            }
            "answer" -> {
                require(args.size == 7)
                val view = phone.answer(args[5].toLong(), RouteChoice.valueOf(args[6]))
                snapshotJson.writeValueAsString(view)
            }
            else -> error("Unknown phone operation")
        }
        println(result)
    }
}

package ai.aetherion.server

import ai.aetherion.ai.configuredLocalStoryPort
import ai.aetherion.catalog.SqliteCampaignStorageAdapter
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.CampaignCatalogPin
import ai.aetherion.domain.CampaignId
import java.nio.file.Files
import java.nio.file.Path
import kotlin.system.exitProcess

/** Local text probe. Every line shown here is common to the entire group. */
internal fun eveningConsole(args: Array<String>) {
    require(args.size == 5 && args[4] in setOf("new", "resume"))
    val directory = Files.createDirectories(Path.of(args[2]))
    val id = CampaignId(args[3])
    val completed = runCatching {
        SqliteCatalogAdapter(Path.of(args[1]), expectedCatalogHash()).use { catalog ->
            val pin = CampaignCatalogPin(catalog.identity.snapshotSha256, catalog.identity.registrySha256)
            SqliteCampaignStorageAdapter(directory.resolve("evenings.sqlite"), directory.resolve("backups")).use {
                val table = EveningTable(it, pin, configuredLocalStoryPort())
                if (args[4] == "new") table.start(id, company().also { println("ИИ-Архитектор развивает ваш мир…") })
                converse(id, table)
            }
        }
    }
    completed.exceptionOrNull()?.let { failure ->
        System.err.println("Сбой · " + failure.javaClass.simpleName)
        System.err.println("Пауза. Проверьте имя партии, ввод, сохранение и локальную модель. Повторите с последней записи.")
        exitProcess(2)
    }
}

private fun ask(label: String): String {
    println(label)
    return requireNotNull(readlnOrNull()).trim()
}

private fun company(): Company {
    val count = ask("Сколько игроков за столом (1–4)?").toInt()
    require(count in 1..4)
    val first = if (count == 1) 1 else ask("Кто начал партию? Номер места от 1 до $count.").toInt()
    require(first in 1..count)
    val premise = ask("Игрок $first, опишите свой мир. Места, жителей и зацепки создаст ИИ-Архитектор.")
    return Company("p$first", premise, (1..count).map { hero(it) })
}

private fun hero(number: Int): TrialHero {
    val name = ask("Игрок $number, как зовут вашего героя?")
    val basis = ask("Укажите класс героя из списка ${ClassBasis.entries}").uppercase()
    val skin = ask("Свой образ класса, если хотите. Для пропуска нажмите Enter.")
    return TrialHero("p$number", name, ClassBasis.valueOf(basis), skin.ifEmpty { null })
}

private fun show(story: Evening) {
    val world = story.world
    println("Мир игрока ${story.group.starter} · ${story.group.premise}")
    println("${world.place} · ${world.person} · ${world.need}\n${world.opening}")
    val quests = mapOf(ThreadName.CENTRAL to world.central, ThreadName.SIDE to world.side)
    val progress = story.progress()
    quests.entries.forEachIndexed { index, (key, description) ->
        val declined = progress.filterValues { it[key] == MoveKind.DECLINE }.keys
        val accepted = progress.filterValues { it[key] == MoveKind.FOLLOW }.keys
        val label = if (declined.isNotEmpty() && accepted.isEmpty()) "От этой зацепки отказались." else description
        println("${index + 1}. $label")
        if (declined.isNotEmpty()) println("Пропустили · ${declined.joinToString()}")
        if (accepted.isNotEmpty()) println("Взялись за дело · ${accepted.joinToString()}")
    }
    println("За столом " + story.group.heroes.joinToString { "${it.seat} — ${it.character}" })
    story.history.takeLast(3).forEach { println("${it.hero.seat} · ${it.hero.words}\n${it.gm.reply} ${it.gm.development}") }
}

private fun converse(id: CampaignId, table: EveningTable) {
    var story = table.read(id)
    show(story)
    while (true) {
        val version = story.history.size.toLong()
        println("Сохранено · $version. /пауза завершает вечер, /мир показывает общее положение.")
        val command = readCommand(story) ?: return
        if (command.second == "/мир") {
            show(story)
            continue
        }
        val line = playerLine(command.first, command.second)
        val ok = line.kind == MoveKind.QUESTION || ask("${line.seat} · ${line.words} Подтверждаете? Напишите да.").lowercase() == "да"
        if (ok) println("ИИ-ГМ обдумывает ответ…")
        try {
            table.play(id, version, line, ok)?.let(::present)
        } catch (_: UnrecordedDecision) {
            println("ИИ-ГМ не продолжил сцену. Решение не записано. Можно повторить команду или изменить её.")
        }
        story = table.read(id)
    }
}

private fun readCommand(story: Evening): Pair<String, String>? {
    val heroes = story.group.heroes
    val seat = if (heroes.size == 1) "1" else ask("Кто говорит? Номер игрока или /пауза.")
    if (seat == "/пауза") return null
    val hero = heroes[seat.toInt() - 1]
    println("${hero.character}, что вы делаете или говорите? /вопрос текст · /беру 1 или 2 · /отказ 1 или 2")
    val words = readlnOrNull()?.trim() ?: return null
    return if (words == "/пауза") null else hero.seat to words
}

internal fun playerLine(seat: String, words: String): HeroLine {
    if (words.startsWith("/вопрос ")) return HeroLine(seat, MoveKind.QUESTION, null, words.substringAfter(' '))
    if (!words.startsWith('/')) return HeroLine(seat, MoveKind.FREE, null, words)
    val parts = words.split(' ', limit = 2)
    require(parts.first() == "/беру" || parts.first() == "/отказ")
    val move = if (parts.first() == "/беру") MoveKind.FOLLOW else MoveKind.DECLINE
    return HeroLine(seat, move, ThreadName.entries[parts.last().toInt() - 1], words)
}

private fun present(answer: Narration) {
    when (answer.kind) {
        NarrationKind.SCENE -> println("ИИ-ГМ · ${answer.reply}\n${answer.development}")
        NarrationKind.RULE -> println("Для этого нужно правило за пределами мирной пробы. Ход не записан.")
        else -> println("Без изменения мира · ${answer.reply}")
    }
}

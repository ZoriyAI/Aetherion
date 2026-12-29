package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode

private const val PRIVATE_QUESTION =
    "\nЛичный QUESTION обращён к ведущему, не к жителю. Герой не произносит current.words вслух в мире. " +
        "Не двигай время и сцену и не придумывай новый ответ свидетеля. " +
        "Напомни только доступные игроку подтверждённые сведения. При нехватке фактов уточни. " +
        "Вспоминая сцену, назови конкретные общие наблюдения из world.opening, затем учти recent, continuity и localChange. " +
        "Позднейшее изменение важнее исходной обстановки. Пустой recent не отменяет того, что все видели в начале. " +
        "В recent связывай заявку hero.words с её автором hero.seat. " +
        "Реакцию жителей сверяй по gm.reply и gm.development той же записи. " +
        "Не приписывай инициативу героя жителю или всей группе. Намерение ещё не результат. " +
        "Задача жителя и предложенный путь не означают обещания героев. Не выдавай отсутствие записи за отрицание события."

internal fun initiativeGuide(data: JsonNode) = buildString {
    if (data.at("/current/kind").asText() == "QUESTION" && data.at("/current/words").asText().isNotBlank()) {
        append(PRIVATE_QUESTION)
    }
    if (data.has("playerIntentions")) {
        append("\nplayerIntentions — прежние слова самих героев. Уважай их замысел и смену планов. Намерение ещё не исполнено.")
    }
    if (data.has("declinedHistory") && data.at("/current/kind").asText() == "QUESTION") {
        append("\nИгрок спрашивает об отказе. Назови дело из declinedHistory точно по его записи. ")
        append("Это личный отказ говорящего. Не подменяй его другим делом из world, не предлагай его снова. ")
        append("По continuity.partyDecisions различай решения других и отсутствие выбора.")
    } else if (data.has("declinedBySpeaker")) {
        append("\nГерой отказался от дел из declinedBySpeaker. Не перенаправляй к ним через жителей, препятствия или поручения. ")
        append("Продолжай собственную инициативу героя. Если нет известной причины для препятствия, дай увидеть результат.")
    }
    if (data.has("continuity") && data.at("/current/kind").asText() == "QUESTION") {
        append("\nЛичные записи скрыты. Не делай вывод, будто никто не помог. Учитывай только подтверждённые поступки.")
        append("\nВ ANSWER заполни reply ответом или уточняющим вопросом. Пустым оставь только development.")
    }
}

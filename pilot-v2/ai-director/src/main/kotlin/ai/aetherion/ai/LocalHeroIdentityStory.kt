package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode

/** Hero identity guides grammar and address; it never selects a mechanical operation. */
internal object LocalHeroIdentityStory {
    fun instruction(role: StoryRole, data: JsonNode): String {
        val heroes = when (role) {
            StoryRole.ARCHITECT -> data.path("heroes")
            StoryRole.GM -> data.at("/group/heroes")
            else -> return ""
        }
        if (!heroes.isArray) return ""
        val gender = if (heroes.any { it.has("gender") }) GENDER else ""
        val heritage = if (heroes.any { it.has("heritage") }) HERITAGE else ""
        val origin = if (heroes.any { it.has("originId") }) ORIGIN else ""
        return gender + heritage + origin
    }

    private const val GENDER = "\nheroes.gender — пол героя, выбранный игроком: FEMALE — женский, MALE — мужской. " +
        "Согласуй с ним обращения, местоимения и род слов о соответствующем герое по его seat. " +
        "Отсутствие gender означает, что пол не указан: обращайся по имени или нейтрально. " +
        "Не выводи пол из имени, класса или образа skin. Пол не меняет способности и правила D&D."

    private const val ORIGIN = "\nheroes.originId — выбранный игроком вариант из worldTerms.setting.origins для этого героя по seat; " +
        "его heritage соответствует народу peoples по позиции выбранного id. " +
        "Связывай сцены с life и example как возможным личным опытом, не назначай биографию за игрока. " +
        "background — рекомендация обучения, которую игрок вправе заменить независимо от происхождения. " +
        "Принятый SHEET остаётся единственным источником чисел, навыков и владений. " +
        "Название народа или originId не даёт бонуса, знания, доступа или автоматического успеха. " +
        "Отсутствие originId означает собственный образ или открытый выбор: не выбирай происхождение за героя."

    private const val HERITAGE = "\nheroes.heritage — выбранный самим игроком народ и культурное самоопределение героя по seat. " +
        "Свяжи этот выбор с культурой, эпохой, регионами, обществом, занятиями и названиями навыков в рамках worldTerms.setting. " +
        "Сохрани отдельные неизменные правила D&D: народ не назначает черты вида, бонусы, способности или исходы. " +
        "Не навязывай биографию, убеждения, поведение или решения героя и не переноси его в другую вселенную. " +
        "При отсутствии heritage народ не указан. Не угадывай народ и пол по имени, классу, образу или предложению модели."
}

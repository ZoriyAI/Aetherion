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
        return gender + heritage
    }

    private const val GENDER = "\nheroes.gender — пол героя, выбранный игроком: FEMALE — женский, MALE — мужской. " +
        "Согласуй с ним обращения, местоимения и род слов о соответствующем герое по его seat. " +
        "Отсутствие gender означает, что пол не указан: обращайся по имени или нейтрально. " +
        "Не выводи пол из имени, класса или образа skin. Пол не меняет способности и правила D&D."

    private const val HERITAGE = "\nheroes.heritage — выбранный самим игроком народ и культурное самоопределение героя по seat. " +
        "Свяжи этот выбор с культурой, эпохой, регионами, обществом, занятиями и названиями навыков в рамках worldTerms.setting. " +
        "Сохрани отдельные неизменные правила D&D: народ не назначает черты вида, бонусы, способности или исходы. " +
        "Не навязывай биографию, убеждения, поведение или решения героя и не переноси его в другую вселенную. " +
        "При отсутствии heritage народ не указан. Не угадывай народ и пол по имени, классу, образу или предложению модели."
}

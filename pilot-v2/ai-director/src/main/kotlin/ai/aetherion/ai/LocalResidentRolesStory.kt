package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode

/**
 * The live model omitted the complete negotiated resident-role extension.
 *
 * [LocalStoryAdapter] signals this transport-contract mismatch to the campaign server, which owns
 * regeneration and draft validation. Individual missing fields and semantic errors remain server-owned.
 */
class MissingResidentRoles : IllegalArgumentException("MISSING_RESIDENT_ROLES")

/**
 * Opt-in public occupation contract composed by [LocalStorySchema] and [LocalStoryAdapter].
 *
 * Slot keys identify residents; occupation is public fiction and grants no mechanics. Legacy requests,
 * [StoryRole.fields], service inquiries and return-history response fields retain their contracts.
 * The server owns slot occupancy, exact response validation, identity persistence and retry policy.
 */
internal object LocalResidentRolesStory {
    /** An actual boolean opts into generation; unrelated architect modes never inherit draft fields. */
    fun enabled(role: StoryRole, data: JsonNode): Boolean = role == StoryRole.ARCHITECT &&
        data.path("residentRoles").isBoolean &&
        data.path("residentRoles").booleanValue() &&
        !data.has("knowledgeMenu") &&
        !LocalPlaceHistoryStory.isReturn(role, data) &&
        !LocalServiceStory.isInquiry(role, data)

    /** Extend only resident slots already offered by the selected base schema, preserving their order. */
    fun fields(role: StoryRole, data: JsonNode, base: List<String>): List<String> =
        if (enabled(role, data)) ResidentRoleFields.slots.filter { it.person in base }.map { it.role } else emptyList()

    /**
     * Decode each full-scene identity before prose so later names and occupations can inform opening.
     * Reuses [ResidentRoleFields.slots], changes no field set and leaves every special/legacy mode alone.
     * Ordering supports generation; the server still owns semantic validation and bounded regeneration.
     */
    fun orderDraft(role: StoryRole, data: JsonNode, fields: List<String>): List<String> {
        if (!enabled(role, data) ||
            !data.path("sceneResidents").isBoolean ||
            !data.path("sceneResidents").booleanValue() ||
            data.path("localPassage").asBoolean()
        ) {
            return fields
        }
        val cast = ResidentRoleFields.slots.filter { it.person in fields }
            .flatMap { listOf(it.person, it.role, it.need) }.filter { it in fields }
        return fields.filter { it == "place" } + cast + fields.filterNot { it == "place" || it in cast }
    }

    fun fieldSchema(role: StoryRole, field: String, data: JsonNode): Map<String, Any>? = if (enabled(role, data) && isRoleField(field)) {
        mapOf("type" to "string", "maxLength" to ResidentRoleFields.LIMIT)
    } else {
        null
    }

    fun isRoleField(field: String): Boolean = field in ResidentRoleFields.names

    /** Detect only a wholly absent extension, so campaign parsing owns all other validation failures. */
    fun requireNegotiatedFields(role: StoryRole, data: JsonNode, response: JsonNode?) {
        if (enabled(role, data) &&
            (data.path("sceneResidents").asBoolean() || data.path("localPassage").asBoolean()) &&
            response?.isObject == true &&
            ResidentRoleFields.names.none { response.has(it) }
        ) {
            throw MissingResidentRoles()
        }
    }

    /** Include role guidance only where the public context actually carries the new contract. */
    fun instruction(role: StoryRole, data: JsonNode): String = when {
        enabled(role, data) -> DRAFT
        usesPublicRoles(role, data) -> PUBLIC
        else -> ""
    }

    private fun usesPublicRoles(role: StoryRole, data: JsonNode): Boolean = when (role) {
        StoryRole.GM, StoryRole.ACTIVITY -> publicRoles(data)
        StoryRole.ACCOUNT_REVIEW -> data.has("witnessInquiry") && publicRoles(data)
        StoryRole.ARCHITECT -> LocalPlaceHistoryStory.isReturn(role, data) &&
            data.path("returnResidents").any { it.path("role").isTextual }
        else -> false
    }

    private fun publicRoles(data: JsonNode): Boolean = data.path("people").any { it.path("role").isTextual }

    private val DRAFT = """

        residentRoles=true: personRole — публичное занятие person; secondRole — secondPerson; thirdRole — thirdPerson.
        Для каждого присутствующего жителя роль — короткая непустая строка до ${ResidentRoleFields.LIMIT} символов без переноса.
        Роль пуста тогда и только тогда, когда соответствующий житель отсутствует. Имя и цель не заменяют роль.
        Разным людям разрешено одинаковое занятие: не делай роли уникальными и не смешивай их личности.
        Соблюдай явно заданные в premise количества людей и занятий, их различия и замысел мира.
        Сначала распредели заданные занятия по людям. Повторяй одно занятие дословно столько раз, сколько указано.
        В person, secondPerson и thirdPerson пиши имена, без занятия. Сведения о ремесле укажи в соответствующих ролях.
        Не подставляй перечень профессий или шаблон сеттинга. Если роль не задана, придумай её в рамках premise.
        opening и need должны соответствовать role именно этого жителя. Роль не даёт способностей или ресурсов.
        При editingDraft сохраняй соответствие ключа жителя, имени и роли: исправление сцены не создаёт нового человека.
        Меняй имя или роль только при явной правке этого свойства; сохраняй остальных и их личность.
        Все роли пиши на языке worldTerms.locale: RU — русский, EN — английский.
    """.trimIndent().let {
        "\n$it"
    }

    private val PUBLIC = """

        people.role — явное публичное занятие конкретного жителя; ключ people — его стабильная личность.
        people — состав текущей сцены. Нельзя объявлять этих жителей ушедшими или отсутствующими без факта в истории.
        При уточнении адресата назови подходящих по роли жителей, не придумывай преград для обращения.
        Для returnResidents действуют те же ключи и role. Имя, need или обращение не меняют эту связь.
        Опирайся на явные role и identity, не угадывай занятие по имени, цели или порядку людей.
        У нескольких людей может быть одна роль. Если адресат по занятию неоднозначен, уточни кого имеют в виду.
        Не назначай отсутствующего жителя и не переноси чужое свидетельство или согласие между личностями.
        Различай цитату, условное предложение, отказ и согласие самого говорящего.
        Цитата и условное приглашение не означают личный отказ или согласие, исполнение либо решение за других.
        При неоднозначности уточни смысл; не придумывай подтверждение и не превращай условие в отказ.
    """.trimIndent().let {
        "\n$it"
    }
}

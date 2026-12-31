package ai.aetherion.server

import ai.aetherion.domain.ObjectVersion
import ai.aetherion.rules.HeroArmor
import com.fasterxml.jackson.databind.node.ObjectNode

/**
 * Identities are scoped by the database game. Never join a resident or possession by display name.
 * A journey's clock evidence always includes its explicit travel carry, including zero.
 */
internal object CampaignObjects {
    fun changes(before: CampaignSessionV2?, state: CampaignSessionV2): List<ObjectVersion> {
        val old = before?.let(::images).orEmpty().associateBy { it.key }
        val fresh = images(state).associateBy { it.key }
        val changed = fresh.values.filter { old[it.key] != it }
        val departed = (old.keys - fresh.keys).map { old.getValue(it).copy(state = null) }
        return changed + departed
    }

    private fun images(state: CampaignSessionV2): List<ObjectVersion> = buildList {
        val base = state.base
        val story = base.story
        val phase = if (base.phase == CampaignPhase.HANDOFF) CampaignPhase.PLAY else base.phase
        add(image("world", "WORLD", mapOf("stage" to phase, "premise" to story.group.premise), parent = null))
        if (phase != CampaignPhase.PLAY) {
            if (phase == CampaignPhase.DRAFT) add(draftImage(state))
            return@buildList
        }
        val places = state.journey?.away.orEmpty() + (state.here() to state.district())
        places.forEach { (id, site) -> add(image(id, "PLACE", mapOf("name" to site.place, "opening" to site.opening))) }
        add(clockImage(state))
        addAll(threads(story))
        places.forEach { (id, site) -> addAll(residents(id, site)) }
        addAll(heroes(state))
        addAll(roadsAndDeeds(state))
        state.services?.let { addAll(serviceImages(it)) }
        state.commissions?.let { addAll(workImages(it, state.providers())) }
        state.placeHistory?.reports?.forEach {
            add(image(it.key(), "PLACE_REPORT", it.image(), parent = residentId(it.place, it.witness)))
        }
    }

    private fun draftImage(state: CampaignSessionV2): ObjectVersion {
        val details = mapOf("setting" to state.base.story.world, "neighbours" to state.residents.neighbours)
        val roles = state.residents.roles?.current.orEmpty()
        return image("draft", "DRAFT", if (roles.isEmpty()) details else details + ("roles" to roles))
    }

    private fun heroes(state: CampaignSessionV2) = buildList {
        val base = state.base
        base.story.group.heroes.forEach { hero ->
            val seat = hero.seat
            val identity = "hero:$seat"
            val actor = state.actors[seat]?.historyImage()
            val fields = mapOf("name" to hero.character, "skin" to hero.skin, "sheet" to base.sheets[seat], "actor" to actor)
            val identityFields = listOfNotNull(
                hero.species?.let { "species" to it.name },
                hero.elvenLineage?.let { "elvenLineage" to it.name },
                hero.originId?.let { "originId" to it },
            ).toMap()
            val training = state.training[seat]?.let { mapOf("masteries" to it) }.orEmpty()
            val money = state.market?.funds?.get(seat)?.let {
                mapOf("funds" to it, "balanceCp" to state.balance(seat))
            }.orEmpty()
            val location = state.journey?.let { mapOf("place" to it.current) }.orEmpty()
            val gain = state.growth?.gains?.get(seat)?.let { mapOf("levelGain" to it) }.orEmpty()
            add(image(identity, "HERO", fields + identityFields + training + money + location + gain, "class:" + hero.basis.name))
            addAll(equipment(state, seat))
        }
    }

    private fun roadsAndDeeds(state: CampaignSessionV2) = buildList {
        val story = state.base.story
        state.journey?.paths?.forEach {
            val fields = mapOf("to" to it.to, "feet" to it.feet)
            add(image("route:" + it.to.removePrefix("place:"), "ROUTE", fields, parent = it.from))
        }
        state.journey?.deeds?.forEach {
            val line = story.history[it.position].hero
            val fields = mapOf("helper" to "hero:" + line.seat, "place" to it.place, "words" to line.words)
            add(image("aid:" + it.operation, "AID", fields, parent = residentId(it.place, it.recipient)))
        }
    }

    private fun receipt(state: CampaignSessionV2, weapon: HeldWeapon) =
        state.market?.purchases?.singleOrNull { it.instanceId == weapon.instanceId }?.let {
            mapOf("purchase" to mapOf("seller" to state.sellerId(it), "priceCp" to it.quote.priceCp))
        }.orEmpty()

    private fun equipment(state: CampaignSessionV2, seat: String) = buildList {
        val sheet = state.base.sheets[seat] ?: return@buildList
        val owner = "hero:$seat"
        val held = mapOf("owner" to owner)
        val items = listOfNotNull(state.equipped[seat]) + state.pack?.stowed.orEmpty().filter { it.owner == seat }
        items.forEach { weapon ->
            val origin = "hero:" + (state.pack?.origins?.get(weapon.instanceId) ?: seat)
            // Keep the original V4 image byte-for-byte for a weapon in hand. V5 projects absent held as true.
            val grip = if (state.equipped[seat] == weapon) emptyMap() else mapOf("held" to false)
            val status = held + ("ability" to weapon.ability) + grip + receipt(state, weapon)
            add(image(weapon.instanceId, "WEAPON", status, weapon.id, origin))
        }
        sheet.armor?.let { add(image("armor:$seat", "ARMOR", held, it.blueprintId.raw, owner)) }
        if (sheet.shield) add(image("shield:$seat", "SHIELD", held, HeroArmor.SHIELD.blueprintId.raw, owner))
        state.spells[seat].orEmpty().forEach { id -> add(image("prepared:$seat:$id", "SPELL", held, id, owner)) }
        if (seat in state.prepared) add(image("prepared:$seat:cure", "SPELL", held, CampaignSpell.touchHealing.id, owner))
    }

    private fun residents(place: String, site: District) = site.people.keys().map { key ->
        val residents = site.people
        val details = mapOf(
            "person" to site.resident(key),
            "need" to if (key == ResidentKey.OPENING) site.need else residents.neighbours[key.ordinal - 1].need,
            "memory" to residents.memories[key],
        )
        val role = residents.roles?.current?.get(key)
        val described = if (role == null) details else details + ("role" to role)
        image(residentId(place, key), "RESIDENT", described, "monster:commoner", place)
    }

    private fun threads(story: Evening): List<ObjectVersion> {
        val progress = story.progress()
        return ThreadName.entries.map { thread ->
            val idea = if (thread == ThreadName.CENTRAL) story.world.central else story.world.side
            val decisions = progress.filterValues { it.containsKey(thread) }.mapValues { it.value.getValue(thread) }
            image("thread:$thread", "THREAD", mapOf("idea" to idea, "decisions" to decisions))
        }
    }
}

private fun ActorRuntimeState.historyImage() = trialJson.valueToTree<ObjectNode>(this).apply { rageClocks(encode = true) }

private fun image(key: String, kind: String, data: Any, basis: String? = null, parent: String? = "world") =
    ObjectVersion(key, kind, basis, parent, trialJson.writeValueAsString(data))

private fun serviceImages(book: ServiceBook) = buildList {
    book.contacts.forEach { (id, entry) ->
        add(image(id, "SERVICE_CONTACT", entry.image(), parent = residentId(entry.place, entry.witness)))
    }
    book.contracts.forEach {
        val price = book.contacts.getValue(it.contact).terms.rate.cp
        val terms = mapOf("minute" to it.minute, "priceCp" to price)
        add(image("hire:" + it.operation, "HIRE", terms, parent = it.contact))
    }
}

private fun workImages(book: CommissionBook, providers: Map<String, Worker>) = buildList {
    for (order in book.orders) {
        val task = order.task
        val id = residentId(providers.getValue(task.hire).entry.place, task.recipient)
        val data = mapOf("recipient" to id, "minute" to order.minute, "minutes" to task.minutes)
        add(image(order.key(), "WORK_ORDER", data, parent = task.hire))
        book.results[order.key()]?.let {
            val receipt = mapOf("minute" to order.due(), "status" to it.status)
            add(image("result:" + order.operation, "WORK_RESULT", receipt, parent = order.key()))
        }
    }
}

/** Include explicit carry whenever a journey exists; absent travel state does not invent subminute time. */
private fun clockImage(state: CampaignSessionV2): ObjectVersion {
    val carry = state.journey?.let { mapOf("secondsCarry" to it.secondsCarry) }.orEmpty()
    val clock = mapOf("minute" to state.minute) + carry
    return image("clock:world", "CLOCK", clock)
}

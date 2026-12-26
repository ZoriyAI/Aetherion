package ai.aetherion.server

import ai.aetherion.domain.ObjectVersion
import ai.aetherion.rules.HeroArmor

/** Identities are scoped by the database game. Never join a resident or possession by display name. */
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
            if (phase == CampaignPhase.DRAFT) {
                add(image("draft", "DRAFT", mapOf("setting" to story.world, "neighbours" to state.residents.neighbours)))
            }
            return@buildList
        }
        add(image("place:opening", "PLACE", mapOf("name" to story.world.place, "opening" to story.world.opening)))
        add(image("clock:world", "CLOCK", mapOf("minute" to state.minute)))
        addAll(threads(story))
        addAll(residents(state))
        story.group.heroes.forEach { hero ->
            val seat = hero.seat
            val identity = "hero:$seat"
            val fields = mapOf("name" to hero.character, "skin" to hero.skin, "sheet" to base.sheets[seat], "actor" to state.actors[seat])
            val training = state.training[seat]?.let { mapOf("masteries" to it) }.orEmpty()
            val money = state.market?.funds?.get(seat)?.let {
                mapOf("funds" to it, "balanceCp" to state.market.balance(seat, hero.basis))
            }.orEmpty()
            add(image(identity, "HERO", fields + training + money, "class:" + hero.basis.name))
            addAll(equipment(state, seat))
        }
    }

    private fun receipt(state: CampaignSessionV2, weapon: HeldWeapon) =
        state.market?.purchases?.singleOrNull { it.instanceId == weapon.instanceId }?.let {
            mapOf("purchase" to mapOf("seller" to it.quote.seller.instance, "priceCp" to it.quote.priceCp))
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
        if (seat in state.prepared) add(image("prepared:$seat:cure", "SPELL", held, "spell:cure-wounds", owner))
    }

    private fun residents(state: CampaignSessionV2) = state.residents.keys().map { key ->
        val world = state.base.story.world
        val residents = state.residents
        val details = mapOf(
            "person" to residents.person(key, world),
            "need" to residents.need(key, world),
            "memory" to residents.memories[key],
        )
        image(key.instance, "RESIDENT", details, "monster:commoner", "place:opening")
    }

    private fun threads(story: Evening): List<ObjectVersion> {
        val progress = story.progress()
        return ThreadName.entries.map { thread ->
            val idea = if (thread == ThreadName.CENTRAL) story.world.central else story.world.side
            val decisions = progress.filterValues { it.containsKey(thread) }.mapValues { it.value.getValue(thread) }
            image("thread:$thread", "THREAD", mapOf("idea" to idea, "decisions" to decisions))
        }
    }

    private fun image(key: String, kind: String, data: Any, basis: String? = null, parent: String? = "world") =
        ObjectVersion(key, kind, basis, parent, trialJson.writeValueAsString(data))
}

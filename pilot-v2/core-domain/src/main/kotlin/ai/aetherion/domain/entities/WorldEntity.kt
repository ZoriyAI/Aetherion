package ai.aetherion.domain

import kotlin.reflect.KClass

private fun snapshot(components: List<Component>): List<Component> {
    val frozen = buildList { addAll(components) }
    require(frozen.distinctBy { it::class }.size == frozen.size)
    return frozen
}

class WorldEntity(val id: EntityId, val blueprintId: BlueprintId? = null, components: List<Component> = emptyList()) {
    val components = snapshot(components)

    inline fun <reified T : Component> get(): T? = components.filterIsInstance<T>().singleOrNull()

    fun withComponent(component: Component): WorldEntity =
        WorldEntity(id, blueprintId, components.filterNot { it::class == component::class } + component)

    fun withoutComponent(type: KClass<out Component>): WorldEntity =
        WorldEntity(id, blueprintId, components.filterNot { it::class == type })

    private fun keyFields() = listOf(id, blueprintId, components)

    override fun equals(other: Any?): Boolean = this === other || (other is WorldEntity && keyFields() == other.keyFields())

    override fun hashCode(): Int = keyFields().hashCode()
}

class Blueprint(val id: BlueprintId, components: List<Component>) {
    val components = snapshot(components)

    init {
        require(this.components.all(::isStatic))
    }

    fun instantiate(id: EntityId): WorldEntity = WorldEntity(id, this.id, components)

    private fun isStatic(component: Component): Boolean = when (component) {
        is EquippableComponent -> component.equippedBy == null
        is LightEmitterComponent -> component.expiresAtRound == null
        is MagicStateComponent -> !component.suppressed && component.activeEffect != ActiveMagicState.ACTIVE
        is ContainerComponent -> component.containedEntityIds.isEmpty()
        is ActionProvider, is ConsumableComponent, is KeyComponent, is MaterialPartsComponent, is WeaponComponent -> true
    }

    override fun equals(other: Any?): Boolean = this === other || (other is Blueprint && id == other.id && components == other.components)

    override fun hashCode(): Int = 31 * id.hashCode() + components.hashCode()
}

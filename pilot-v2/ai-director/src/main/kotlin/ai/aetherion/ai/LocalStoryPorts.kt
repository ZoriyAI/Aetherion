package ai.aetherion.ai

/** Server-side configuration for local inference. */
internal data class LocalStoryEndpoint(val port: Int, val model: String, val keyFile: String?)

internal class LocalStoryEndpoints(environment: Map<String, String>) {
    private val default = LocalStoryEndpoint(
        environment["AETHERION_AI_PORT"]?.toInt() ?: 8080,
        environment["AETHERION_AI_MODEL"] ?: "qwen4-local",
        environment["AETHERION_AI_KEY_FILE"],
    )
    private val architectPort = environment["AETHERION_ARCHITECT_AI_PORT"]?.toInt() ?: default.port
    private val architect = LocalStoryEndpoint(
        architectPort,
        environment["AETHERION_ARCHITECT_AI_MODEL"] ?: default.model,
        environment["AETHERION_ARCHITECT_AI_KEY_FILE"] ?: default.keyFile.takeIf { architectPort == default.port },
    )

    fun forRole(role: StoryRole): LocalStoryEndpoint = if (role == StoryRole.ARCHITECT) architect else default
}

/** Construct local adapters once and route each proposal by its role. */
fun configuredLocalStoryPort(): StoryPort = localStoryPort(LocalStoryEndpoints(System.getenv())) {
    LocalStoryAdapter(port = it.port, model = it.model, keyFile = it.keyFile)
}

internal fun localStoryPort(endpoints: LocalStoryEndpoints, create: (LocalStoryEndpoint) -> StoryPort): StoryPort {
    val adapters = StoryRole.entries.map(endpoints::forRole).distinct().associateWith(create)
    return StoryPort { role, context -> adapters.getValue(endpoints.forRole(role)).propose(role, context) }
}

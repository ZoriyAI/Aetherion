package ai.aetherion.arch

import com.tngtech.archunit.core.importer.ClassFileImporter
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.lang.reflect.GenericArrayType
import java.lang.reflect.ParameterizedType
import java.lang.reflect.Type
import java.lang.reflect.TypeVariable
import java.lang.reflect.WildcardType

class BoundaryArchitectureTest {
    private val classes by lazy {
        ClassFileImporter().importPackages(
            *ArchitecturePolicy.modules.values
                .map { "ai.aetherion.$it" }.toTypedArray(),
        )
    }

    @Test
    fun `port contracts cannot expose infrastructure including nested generic types`() {
        val ports = classes.filter {
            it.isInterface &&
                (it.simpleName.endsWith("Port") || it.simpleName.endsWith("Repository"))
        }
        assertTrue(ports.isNotEmpty(), "No ports imported: contract gate would be vacuous")
        val violations = ports.flatMap { port ->
            port.reflect().methods.flatMap { method ->
                (
                    method.genericParameterTypes.toList() + method.genericReturnType +
                        method.genericExceptionTypes.toList()
                    ).flatMap { typeNames(it) }
                    .filterNot { ArchitecturePolicy.standardType(it) || ArchitecturePolicy.module(it) != null }
                    .map { "${port.name}.${method.name} leaks $it" }
            }
        }
        assertTrue(violations.isEmpty(), violations.joinToString("\n"))
    }

    @Test
    fun `outgoing server models and codecs cannot contain raw world objects`() {
        val output = classes.single { it.name == "ai.aetherion.server.ObserverOutputPort" }
        val send = output.methods.filter { it.name == "send" }
        assertTrue(send.isNotEmpty(), "ObserverOutputPort must expose the projected send boundary")
        send.forEach { method ->
            assertTrue(
                method.rawParameterTypes.map { it.name } ==
                    listOf("ai.aetherion.skin.SkinnedObserverView"),
                "${method.fullName} must send exactly SkinnedObserverView, never Any or raw state",
            )
        }
        val boundaries = classes.filter {
            ArchitecturePolicy.module(it.name) == "server" &&
                Regex("(?i).*(?:ObserverOutputPort|ServerMessage|ServerFrame|Outbound|Payload|ProtocolCodec|SessionTransport|Serializer).*")
                    .matches(it.simpleName)
        }
        assertTrue(boundaries.isNotEmpty(), "No outbound boundary imported: projection gate would be vacuous")
        val violations = boundaries.flatMap { boundary ->
            val type = boundary.reflect()
            val signatures = type.declaredFields.map { it.genericType } +
                type.declaredMethods.flatMap { it.genericParameterTypes.toList() + it.genericReturnType }
            signatures.flatMap { rawProjectionLeaks(it, mutableSetOf()) }
                .map { "${boundary.name} exposes $it" }
        }
        assertTrue(violations.isEmpty(), violations.joinToString("\n"))
    }

    private fun rawProjectionLeaks(type: Type, seen: MutableSet<String>): Set<String> = typeNames(type).flatMap { name ->
        when {
            name.substringAfterLast('.').substringBefore('$') in
                setOf("WorldState", "CampaignState", "WorldEntity", "Blueprint") -> setOf(name)
            !seen.add(name) || !name.startsWith("ai.aetherion.") -> emptySet()
            else -> Class.forName(name).declaredFields.filterNot {
                java.lang.reflect.Modifier.isStatic(it.modifiers)
            }.flatMap { rawProjectionLeaks(it.genericType, seen) }.toSet()
        }
    }.toSet()

    private fun typeNames(type: Type, seen: Set<String> = emptySet()): Set<String> {
        if (type.typeName in seen) return emptySet()
        val next = seen + type.typeName
        return when (type) {
            is Class<*> -> if (type.isArray) typeNames(type.componentType, next) else setOf(type.name)
            is ParameterizedType -> typeNames(type.rawType, next) +
                type.actualTypeArguments.flatMap { typeNames(it, next) }
            is GenericArrayType -> typeNames(type.genericComponentType, next)
            is WildcardType -> (type.upperBounds + type.lowerBounds).flatMap { typeNames(it, next) }.toSet()
            is TypeVariable<*> -> type.bounds.flatMap { typeNames(it, next) }.toSet()
            else -> error("Unrecognized signature type: $type")
        }
    }
}

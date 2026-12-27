import org.jetbrains.kotlin.gradle.dsl.KotlinJvmProjectExtension

plugins {
    base
    alias(libs.plugins.kotlin) apply false
}

val versions = libs
allprojects {
    repositories { mavenCentral() }
}
subprojects {
    apply(plugin = "org.jetbrains.kotlin.jvm")
    group = "ai.aetherion"
    version = "2.0.0-dev"
    extensions.configure<KotlinJvmProjectExtension> {
        jvmToolchain(21)
        compilerOptions {
            allWarningsAsErrors.set(true)
            freeCompilerArgs.add("-Xconsistent-data-class-copy-visibility")
        }
    }
    dependencies {
        "testImplementation"(platform(versions.junit.bom))
        "testImplementation"(versions.junit.jupiter)
        "testRuntimeOnly"(versions.junit.engine)
    }
    // Independent table audits compare the packaged server and the nested project JARs byte for byte.
    tasks.withType<AbstractArchiveTask>().configureEach {
        isPreserveFileTimestamps = false
        isReproducibleFileOrder = true
    }
    tasks.withType<Test>().configureEach {
        useJUnitPlatform()
        systemProperty("aetherion.root", rootDir.absolutePath)
        maxHeapSize = "448m"
        jvmArgs("-XX:ActiveProcessorCount=2")
        testLogging { events("failed", "skipped") }
    }
}

val detektTools by configurations.creating
val ktlintTools by configurations.creating {
    attributes.attribute(Bundling.BUNDLING_ATTRIBUTE, objects.named(Bundling.SHADOWED))
}
dependencies {
    detektTools(libs.detekt)
    ktlintTools(libs.ktlint)
}
val modules = subprojects.map { it.name }.sorted()
val detekt by tasks.registering(JavaExec::class) {
    classpath = detektTools
    mainClass.set("io.gitlab.arturbosch.detekt.cli.Main")
    args("--input", modules.joinToString(",") { "$it/src" }, "--config", "detekt.yml")
}
fun registerStyle(taskName: String, format: Boolean) = tasks.register<JavaExec>(taskName) {
    classpath = ktlintTools
    mainClass.set("com.pinterest.ktlint.Main")
    if (format) args("--format")
    args(modules.map { "$it/src/**/*.kt" })
}
val ktlint = registerStyle("ktlint", false)
registerStyle("ktlintFormat", true)
tasks.withType<JavaExec>().configureEach {
    maxHeapSize = "512m"
    jvmArgs("-XX:ActiveProcessorCount=2")
}
tasks.check { dependsOn(detekt, ktlint, subprojects.map { it.tasks.named("check") }) }

apply(from = "gradle/licenses.gradle.kts")
tasks.check { dependsOn("licenseGate", "thirdPartyNotices") }

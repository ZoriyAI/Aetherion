import java.nio.file.Files
import org.jetbrains.kotlin.gradle.dsl.KotlinJvmProjectExtension
import org.jetbrains.dokka.gradle.engine.parameters.VisibilityModifier

plugins {
    base
    id("org.jetbrains.dokka") version "2.1.0"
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
    // JVM and subprocess scratch belongs to this invocation alone, including failed tests.
    // Reports stay outside it. Never infer ownership from a prefix in the system temp directory.
    val testScratch = objects.fileCollection()
    val discardTestScratch = tasks.register<Delete>("discardTestScratch") {
        setFollowSymlinks(false)
        delete(testScratch)
    }
    tasks.withType<Test>().configureEach {
        finalizedBy(discardTestScratch)
        doFirst {
            val scratch = Files.createTempDirectory(temporaryDir.toPath(), "suite-").toFile()
            testScratch.from(scratch)
            systemProperty("java.io.tmpdir", scratch.absolutePath)
            environment("TMPDIR", scratch.absolutePath)
            environment("TMP", scratch.absolutePath)
            environment("TEMP", scratch.absolutePath)
        }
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

// One offline reference for the entire game. Internal rules must remain discoverable across module boundaries.
val production = subprojects.filter { it.file("src/main/kotlin").isDirectory }
dokka {
    moduleName.set("Pilot")
    dokkaPublications.html {
        offlineMode.set(true)
        outputDirectory.set(layout.buildDirectory.dir("reference/dokka-raw"))
        suppressInheritedMembers.set(false)
    }
    dokkaSourceSets.register("main") {
        sourceRoots.from(production.map { it.file("src/main/kotlin") })
        classpath.from(production.map { it.configurations.named("compileClasspath") })
        documentedVisibilities.set(
            setOf(VisibilityModifier.Public, VisibilityModifier.Protected, VisibilityModifier.Internal, VisibilityModifier.Private),
        )
        jdkVersion.set(21)
        enableJdkDocumentationLink.set(false)
        enableKotlinStdLibDocumentationLink.set(false)
        enableAndroidDocumentationLink.set(false)
    }
}

// Use the project's own compiler for source declarations and JVM relationships. No tools ship in the game.
val docCompiler by configurations.creating {
    isCanBeConsumed = false
}
dependencies {
    docCompiler("org.jetbrains.kotlin:kotlin-compiler-embeddable:${libs.versions.kotlin.get()}")
}
val docInventory = layout.buildDirectory.file("reference/types.tsv")
val java21 = project(":server-app").extensions.getByType<JavaToolchainService>().launcherFor {
    languageVersion.set(JavaLanguageVersion.of(21))
}
val typeInventory by tasks.registering(Exec::class) {
    dependsOn(production.map { it.tasks.named("testClasses") })
    inputs.files(docCompiler, "verification/kdoc/TypeInventory.java")
    inputs.files(production.map { it.file("src/main/kotlin") })
    inputs.files(production.map { it.layout.buildDirectory.dir("classes/kotlin") })
    outputs.file(docInventory)
    doFirst {
        commandLine(
            java21.get().executablePath, "-Xmx768m", "-Dfile.encoding=UTF-8", "-cp", docCompiler.asPath,
            "verification/kdoc/TypeInventory.java", rootDir.absolutePath, *production.map { it.name }.sorted().toTypedArray(),
        )
        standardOutput = docInventory.get().asFile.outputStream()
    }
}
val kdoc by tasks.registering(Exec::class) {
    group = "documentation"
    description = "Build offline Kotlin API, type relationships and test navigation."
    dependsOn(typeInventory, "dokkaGeneratePublicationHtml")
    val html = layout.buildDirectory.dir("reference/dokka-raw")
    inputs.files("verification/kdoc/reference.py", "verification/kdoc/map.html", docInventory, html)
    val target = layout.buildDirectory.dir("dokka")
    outputs.dir(target)
    commandLine("python3", "-B", "verification/kdoc/reference.py", docInventory.get().asFile, html.get().asFile, target.get().asFile)
}
tasks.named("build") { dependsOn(kdoc) }

val checkReference by tasks.registering(Exec::class) {
    group = "verification"
    commandLine("python3", "-B", "verification/kdoc/test_reference.py")
}
tasks.check { dependsOn(checkReference) }

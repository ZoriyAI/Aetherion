plugins { kotlin("jvm") }

dependencies {
    testImplementation(project(":core-domain"))
    testImplementation(project(":core-rules"))
    testImplementation(project(":catalog-store"))
    testImplementation(project(":observer-projection"))
    testImplementation(project(":world-skin"))
    testImplementation(project(":ai-director"))
    testImplementation(project(":server-app"))
    testImplementation(libs.archunit)
    testImplementation(libs.schema)
}

// Reuse the compiler already resolved for KDoc. No compiler ships with the game or new dependency is declared.
tasks.named<Test>("test") {
    val compiler = rootProject.configurations.named("docCompiler")
    inputs.files(compiler)
    doFirst {
        systemProperty("aetherion.compiler.classpath", compiler.get().asPath)
        systemProperty("aetherion.consumer.classpath", classpath.asPath)
    }
}

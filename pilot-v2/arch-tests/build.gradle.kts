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

plugins { kotlin("jvm") }

dependencies {
    implementation(project(":core-domain"))
    implementation(libs.sqlite)
    implementation(libs.jackson)
    implementation(libs.flyway)
}

tasks.jar { exclude("entities.weapon.jsonl") }

tasks.processResources {
    from(rootProject.file("data/stage2-graph.json"))
    from(rootProject.file("data/catalog-text-v1.json"))
    from(rootProject.file("data/prototypes-v1.sqlite"))
    from(rootProject.file("data/prototypes-v1.json"))
}

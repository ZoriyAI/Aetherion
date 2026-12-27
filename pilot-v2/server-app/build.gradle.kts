plugins { kotlin("jvm"); application }

dependencies {
    implementation(project(":core-domain"))
    implementation(project(":core-rules"))
    implementation(project(":catalog-store"))
    implementation(project(":observer-projection"))
    implementation(project(":world-skin"))
    implementation(project(":ai-director"))
    implementation(libs.jackson)
    implementation(libs.schema)
}

configure<JavaApplication> { mainClass.set("ai.aetherion.server.MainKt") }
tasks.named<JavaExec>("run") {
    workingDir(rootDir)
}

tasks.processResources {
    from(rootProject.file("data/verified.json"))
}

distributions.main {
    contents {
        from(rootProject.file("../LICENSE-SRD-5.2.1-CC-BY-4.0.txt"))
        from(rootProject.file("../docs/srd-review/ATTRIBUTION.md"))
        from(rootProject.file("data")) { into("data"); include("catalog-v2.sqlite", "catalog-text-v1.sqlite", "catalog-text-v1.json", "verified.json", "stage2-graph.sqlite", "stage2-rules.json", "stage2-graph.json") }
        from(rootProject.file("examples")) { into("examples") }
    }
}

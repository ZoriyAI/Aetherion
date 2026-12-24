plugins { kotlin("jvm") }

dependencies {
    implementation(project(":core-domain"))
    implementation(libs.sqlite)
    implementation(libs.jackson)
    implementation(libs.flyway)
}

tasks.processResources { from(rootProject.file("../docs/srd-review/entities.weapon.jsonl")) }

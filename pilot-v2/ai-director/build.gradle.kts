plugins { kotlin("jvm") }

dependencies {
    implementation(project(":core-domain"))
    implementation(project(":core-rules"))
    implementation(project(":observer-projection"))
    implementation(libs.schema)
}

sourceSets.main { resources.srcDir(rootProject.file("contracts")) }

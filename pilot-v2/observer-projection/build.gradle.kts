plugins { kotlin("jvm") }

dependencies {
    implementation(project(":core-domain"))
    testImplementation(project(":core-rules"))
}

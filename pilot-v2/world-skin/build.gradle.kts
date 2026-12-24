plugins { kotlin("jvm") }

dependencies {
    implementation(project(":core-domain"))
    implementation(project(":observer-projection"))
    implementation(libs.icu)
    testImplementation(libs.jackson)
}

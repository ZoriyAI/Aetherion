pluginManagement {
    repositories {
        mavenCentral()
        gradlePluginPortal()
    }
}

rootProject.name = "aetherion-pilot-2"
include(
    "core-domain",
    "core-rules",
    "catalog-store",
    "observer-projection",
    "world-skin",
    "ai-director",
    "server-app",
    "arch-tests",
)

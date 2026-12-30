package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.rules.HeroArmorTable
import java.nio.file.Path

private val growthArmorTable by lazy {
    val path = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
    SqliteCatalogAdapter(path, expectedCatalogHash()).use { HeroArmorTable.load(it) }
}

internal fun growthSheet(
    basis: ClassBasis,
    gain: LevelGain? = null,
    constitution: Int = 14,
    species: HeroSpecies? = null,
): CharacterSheet = characterInput(basis).copy(constitution = constitution).build(
    hero(basis).copy(species = species),
    growthArmorTable,
    gain = gain,
)

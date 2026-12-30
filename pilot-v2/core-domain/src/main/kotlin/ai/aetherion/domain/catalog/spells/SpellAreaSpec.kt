package ai.aetherion.domain

/** The range of a cast is independent of its footprint, placement and later movement. */
sealed interface SpellAreaSpec {
    data class Sphere(val radius: Feet) : SpellAreaSpec
    data class Cylinder(val radius: Feet, val height: Feet) : SpellAreaSpec
    data class Cone(val length: Feet) : SpellAreaSpec
    data class Cube(val edge: Feet) : SpellAreaSpec
    data class Line(val length: Feet, val width: Feet) : SpellAreaSpec
    data class Emanation(val radius: Feet) : SpellAreaSpec
    data class MultipleSpheres(val centers: Int, val radius: Feet) : SpellAreaSpec
    data class AdjoiningCubes(val maximum: Int, val edge: Feet) : SpellAreaSpec
    data class RollingSphere(val diameter: Feet, val movement: Feet, val proximity: Feet) : SpellAreaSpec
    data class MovingCylinder(val shape: Cylinder, val movement: Feet) : SpellAreaSpec
    data class CloudAndStrike(val cloud: Cylinder, val strikeRadius: Feet) : SpellAreaSpec
    data class Weather(val radiusMiles: Int) : SpellAreaSpec
    data class Glyph(val surfaceDiameter: Feet, val breakDistance: Feet, val explosiveRadius: Feet) : SpellAreaSpec

    /** A source reference, never permission to invent or execute a missing stat block. */
    data class Summon(val statBlockRef: String) : SpellAreaSpec
    data class WallOrRing(val length: Feet, val height: Feet, val diameter: Feet, val ringHeight: Feet, val thickness: Feet) :
        SpellAreaSpec
    data class PanelsOrDomeOrGlobe(val count: Int, val edge: Feet, val radius: Feet, val thicknessInches: Double) : SpellAreaSpec
    data class StonePanels(
        val count: Int,
        val width: Feet,
        val length: Feet,
        val thicknessInches: Int,
        val alternateLength: Feet,
        val alternateThicknessInches: Int,
    ) : SpellAreaSpec
}

enum class RelationKind { INCLUDES, FAMILIAR_FORM, POSSIBLE_FORM }

data class ReviewedPart(val id: PartId, val material: MaterialId?, val page: Int)

data class ReviewedLink(val kind: RelationKind, val target: BlueprintId, val page: Int)

data class ReviewedArea(val spec: SpellAreaSpec, val page: Int)

interface RuleGraph {
    fun parts(id: BlueprintId): List<ReviewedPart>
    fun links(id: BlueprintId): List<ReviewedLink>
    fun area(id: BlueprintId): ReviewedArea?
}

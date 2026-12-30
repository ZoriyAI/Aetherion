package ai.aetherion.catalog

import ai.aetherion.domain.Feet
import ai.aetherion.domain.SpellAreaSpec as Area

internal class AreaReader(raw: String) {
    private val args = CatalogJsonFacts.node(raw).also { require(it.isArray) }
    private var index = 0
    private fun positive() = args.required(index++).also { require(it.isInt && it.intValue() > 0) }.intValue()
    private fun feet() = Feet(positive())
    private fun cylinder() = Area.Cylinder(feet(), feet())
    private fun thickness() = args.required(index++).also {
        require(it.isNumber && it.doubleValue().isFinite() && it.doubleValue() > 0)
    }.doubleValue()

    fun read(kind: String): Area {
        val result = when (kind) {
            "SPHERE" -> Area.Sphere(feet())
            "CYLINDER" -> cylinder()
            "CONE" -> Area.Cone(feet())
            "CUBE" -> Area.Cube(feet())
            "LINE" -> Area.Line(feet(), feet())
            "EMANATION" -> Area.Emanation(feet())
            else -> composite(kind)
        }
        require(index == args.size())
        return result
    }

    private fun composite(kind: String): Area = when (kind) {
        "MULTI_SPHERE" -> Area.MultipleSpheres(positive(), feet())
        "ADJOINING_CUBES" -> Area.AdjoiningCubes(positive(), feet())
        "ROLLING_SPHERE" -> Area.RollingSphere(feet(), feet(), feet())
        "MOVING_CYLINDER" -> Area.MovingCylinder(cylinder(), feet())
        "CLOUD_AND_STRIKE" -> Area.CloudAndStrike(cylinder(), feet())
        "WEATHER_MILES" -> Area.Weather(positive())
        "GLYPH" -> Area.Glyph(feet(), feet(), feet())
        else -> special(kind)
    }

    private fun special(kind: String): Area = when (kind) {
        "SUMMON" -> Area.Summon(requireNotNull(args.required(index++).textValue()).also { require(it.isNotBlank()) })
        "WALL_OR_RING" -> Area.WallOrRing(feet(), feet(), feet(), feet(), feet())
        "PANELS_OR_DOME_OR_GLOBE" -> Area.PanelsOrDomeOrGlobe(positive(), feet(), feet(), thickness())
        "STONE_PANELS" -> Area.StonePanels(positive(), feet(), feet(), positive(), feet(), positive())
        else -> error("Unsupported area shape: $kind")
    }
}

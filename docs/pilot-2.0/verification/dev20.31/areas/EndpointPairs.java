import ai.aetherion.domain.Point3;
import ai.aetherion.domain.SpellAreaSpec;
import ai.aetherion.rules.Placement;
import java.util.List;
import kotlin.jvm.internal.DefaultConstructorMarker;

/** Compare the closed 60-foot end surface with the next representable external point. */
public final class EndpointPairs {
    private static Point3 farther(int x, int y, int z) {
        if (x != 0) return new Point3(Math.nextAfter((double) x, x * 2.0), y, z);
        if (y != 0) return new Point3(x, Math.nextAfter((double) y, y * 2.0), z);
        return new Point3(x, y, Math.nextAfter((double) z, z * 2.0));
    }

    public static void main(String[] args) throws Exception {
        var origin = new Point3(0, 0, 0);
        int failures = 0;
        var line = SpellAreaSpec.Line.class.getConstructor(int.class, int.class, DefaultConstructorMarker.class);
        var cone = SpellAreaSpec.Cone.class.getConstructor(int.class, DefaultConstructorMarker.class);
        for (SpellAreaSpec shape : List.of(line.newInstance(60, 5, null), cone.newInstance(60, null))) {
            for (int power : new int[]{0, -200, 200}) {
                int all = 0, correct = 0, rejected = 0;
                for (int x = -60; x <= 60; x++) {
                    for (int y = -60; y <= 60; y++) {
                        for (int z = -60; z <= 60; z++) {
                            if (x * x + y * y + z * z != 3600) continue;
                            all++;
                            var axis = new Point3(Double.parseDouble(x + "e" + power),
                                    Double.parseDouble(y + "e" + power), Double.parseDouble(z + "e" + power));
                            try {
                                var p = new Placement(shape, List.of(origin), axis);
                                if (p.contains(new Point3(x, y, z), (a, b) -> true)
                                        && !p.contains(farther(x, y, z), (a, b) -> true)) correct++;
                            } catch (IllegalArgumentException e) {
                                ++rejected;
                            }
                        }
                    }
                }
                if (all != 150) throw new IllegalStateException("Wrong sample count");
                System.out.printf("%s power=%d pairs=%d correct=%d rejected=%d%n",
                        shape.getClass().getSimpleName(), power, all, correct, rejected);
                failures += all - correct;
            }
        }
        if (failures != 0) throw new AssertionError("Incorrect endpoint pairs: " + failures);
    }
}

import ai.aetherion.domain.Point3;
import org.apache.commons.numbers.core.Norm;

import java.util.Random;

/** Independent range check against the compiled game. Apache Numbers stays outside the game classpath. */
public class CheckNorm {
    private static final Point3 ORIGIN = new Point3(0, 0, 0);
    private static final int COUNT = 65_536;

    public static void main(String[] args) {
        Random random = new Random(212);
        int doubleRounding = 0;
        int outside = 0;
        for (int i = 0; i < COUNT; ++i) {
            double x = random.nextInt(241) - 120;
            double y = random.nextInt(241) - 120;
            double z = random.nextInt(241) - 120;
            double expected = Norm.L2.of(x, y, z);
            double distance = ORIGIN.distance(new Point3(x, y, z));
            if (distance != expected) throw new AssertionError("Integer grid mismatch at " + i);
            double nested = Math.hypot(Math.hypot(x, y), z);
            if (nested != distance) ++doubleRounding;
            if ((nested <= 60) != (distance <= 60)) ++outside;
        }
        for (double scale : new double[]{1e-300, 1e-200, 1e200, 1e300}) {
            double expected = Norm.L2.of(3 * scale, 4 * scale, 12 * scale);
            double distance = ORIGIN.distance(new Point3(3 * scale, 4 * scale, 12 * scale));
            if (!Double.isFinite(distance) || Math.abs(distance - expected) > 4 * Math.ulp(expected)) {
                throw new AssertionError("Representable distance lost at scale " + scale);
            }
        }
        System.out.printf("Apache L2: %d integer vectors and 4 extreme scales pass. "
                + "Nested hypot differences: %d, range flips at 60 ft: %d%n", COUNT, doubleRounding, outside);
    }
}

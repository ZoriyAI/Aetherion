import ai.aetherion.domain.Point3;
import ai.aetherion.rules.DistanceMetric;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/** Stdin adapter to packaged rules; the optional rounded-feet mode is a negative control. */
public final class Probe {
    private static final String NEGATIVE_CONTROL = "--negative-control-rounded-feet-within";

    private static Method methodWithPrefix(String prefix) {
        Method[] matches = Arrays.stream(DistanceMetric.class.getMethods())
                .filter(method -> method.getName().startsWith(prefix))
                .toArray(Method[]::new);
        if (matches.length != 1) {
            throw new IllegalStateException("Expected one packaged method for " + prefix);
        }
        return matches[0];
    }

    private static double finite(String text) {
        double value = Double.parseDouble(text);
        if (!Double.isFinite(value)) {
            throw new IllegalArgumentException("Non-finite probe input");
        }
        return value;
    }

    private static Point3 point(double[] values, int offset) {
        return new Point3(values[offset], values[offset + 1], values[offset + 2]);
    }

    public static void main(String[] args) throws Exception {
        if (args.length > 1 || (args.length == 1 && !NEGATIVE_CONTROL.equals(args[0]))) {
            throw new IllegalArgumentException("Unknown probe option");
        }
        boolean negativeControl = args.length == 1;
        Method within = methodWithPrefix("within-");
        Method canSpend = methodWithPrefix("canSpend$");
        try (var input = new BufferedReader(
                new InputStreamReader(System.in, StandardCharsets.UTF_8))) {
            String line;
            int row = 0;
            while ((line = input.readLine()) != null) {
                row++;
                String[] fields = line.split("\t", -1);
                if (fields.length != 13) {
                    throw new IllegalArgumentException("Expected 13 columns at row " + row);
                }
                DistanceMetric metric = DistanceMetric.valueOf(fields[1]);
                double[] coordinates = new double[9];
                for (int index = 0; index < coordinates.length; index++) {
                    coordinates[index] = finite(fields[index + 2]);
                }
                Point3 origin = point(coordinates, 0);
                Point3 before = point(coordinates, 3);
                Point3 after = point(coordinates, 6);
                double budget = finite(fields[11]);
                int multiplier = Integer.parseInt(fields[12]);
                if (budget < 0 || multiplier < 1) {
                    throw new IllegalArgumentException("Invalid budget or multiplier at row " + row);
                }
                String actual;
                try {
                    actual = String.valueOf(switch (fields[0]) {
                        case "W" -> {
                            int radius = Integer.parseInt(fields[11]);
                            yield negativeControl
                                    ? metric.feet(origin, before) <= radius
                                    : within.invoke(metric, origin, before, radius);
                        }
                        case "N" -> metric.noCloser(origin, before, after);
                        case "S" -> canSpend.invoke(metric, origin, before, budget, multiplier);
                        default -> throw new IllegalArgumentException("Unknown operation at row " + row);
                    });
                } catch (InvocationTargetException exception) {
                    actual = "ERROR:" + exception.getCause().getClass().getSimpleName();
                } catch (IllegalArgumentException exception) {
                    actual = "ERROR:" + exception.getClass().getSimpleName();
                }
                StringBuilder output = new StringBuilder(actual);
                for (double coordinate : coordinates) {
                    output.append('\t').append(Double.toString(coordinate));
                }
                output.append('\t').append(Double.toString(budget));
                System.out.println(output);
            }
        }
    }
}

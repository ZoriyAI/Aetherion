import ai.aetherion.domain.Point3;
import ai.aetherion.domain.SpellAreaSpec;
import ai.aetherion.rules.Placement;
import kotlin.jvm.internal.DefaultConstructorMarker;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.List;

/** Calls the packaged Kotlin API; all expected geometry belongs to the Python oracle. */
public final class AreaProbe {
    private static boolean flag(String text) {
        return switch (text) {
            case "true" -> true;
            case "false" -> false;
            default -> throw new IllegalArgumentException("invalid boolean flag");
        };
    }

    private static SpellAreaSpec shape(String name, int size, int secondary) throws Exception {
        Class<?> type = switch (name) {
            case "Line" -> SpellAreaSpec.Line.class;
            case "Cone" -> SpellAreaSpec.Cone.class;
            case "Sphere" -> SpellAreaSpec.Sphere.class;
            case "Cylinder" -> SpellAreaSpec.Cylinder.class;
            default -> throw new IllegalArgumentException("unknown shape");
        };
        boolean twoSizes = name.equals("Line") || name.equals("Cylinder");
        if (size <= 0 || (twoSizes ? secondary <= 0 : secondary != 0)) {
            throw new IllegalArgumentException("invalid shape dimensions");
        }
        return (SpellAreaSpec) (twoSizes
                ? type.getConstructor(int.class, int.class, DefaultConstructorMarker.class)
                    .newInstance(size, secondary, null)
                : type.getConstructor(int.class, DefaultConstructorMarker.class)
                    .newInstance(size, null));
    }

    private static void evaluate(String row, int expectedId) throws Exception {
        String[] fields = row.split("\t", -1);
        if (fields.length != 15) {
            throw new IllegalArgumentException("expected exactly 15 input fields");
        }
        int id = Integer.parseInt(fields[0]);
        if (id != expectedId) {
            throw new IllegalArgumentException("noncontiguous or duplicate input id");
        }
        String name = fields[1];
        SpellAreaSpec spec = shape(name, Integer.parseInt(fields[2]), Integer.parseInt(fields[3]));
        double[] coordinates = new double[9];
        for (int index = 0; index < coordinates.length; index++) {
            coordinates[index] = Double.parseDouble(fields[index + 4]);
            if (!Double.isFinite(coordinates[index])) {
                throw new IllegalArgumentException("nonfinite coordinate");
            }
        }
        boolean includeOrigin = flag(fields[13]);
        boolean pathClear = flag(fields[14]);
        boolean directed = name.equals("Line") || name.equals("Cone");
        if (includeOrigin && !directed) {
            throw new IllegalArgumentException("origin choice requires a directed shape");
        }
        Point3 center = new Point3(coordinates[0], coordinates[1], coordinates[2]);
        Point3 point = new Point3(coordinates[3], coordinates[4], coordinates[5]);
        Point3 direction = new Point3(coordinates[6], coordinates[7], coordinates[8]);
        Placement placement = new Placement(spec, List.of(center), directed ? direction : null, includeOrigin);
        int[] pathCalls = {0};
        boolean hit = placement.contains(point, (start, end) -> {
            pathCalls[0]++;
            if (!start.equals(center) || !end.equals(point)) {
                throw new IllegalStateException("incorrect path callback endpoints");
            }
            return pathClear;
        });
        StringBuilder result = new StringBuilder(id + "\tok\t" + hit + "\t" + pathCalls[0]);
        for (double coordinate : coordinates) {
            result.append('\t').append(Double.toString(coordinate));
        }
        System.out.println(result);
    }

    public static void main(String[] args) {
        int rowCount = 0;
        try (BufferedReader input = new BufferedReader(
                new InputStreamReader(System.in, StandardCharsets.UTF_8))) {
            if (args.length != 0) {
                throw new IllegalArgumentException("probe takes TSV on standard input only");
            }
            String row;
            while ((row = input.readLine()) != null) {
                evaluate(row, rowCount);
                rowCount++;
            }
            if (rowCount == 0) {
                throw new IllegalArgumentException("empty input");
            }
        } catch (Exception failure) {
            System.err.println("AreaProbe failed at row " + rowCount + ": " + failure);
            System.exit(2);
        }
    }
}

package ai.aetherion.server;

import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * Invokes the packaged DirectedPaths owner without copying its search algorithm.
 * Synthetic TSV inputs carry case ID, vertex count, mode and keyed directed edges.
 * Outputs retain exact decimal cost and edge identity; malformed input fails the process.
 */
public final class GraphProbe {
    private record Edge(String key, BigDecimal weight) {}

    private GraphProbe() {}

    public static void main(String[] args) throws Exception {
        if (args.length != 1) throw new IllegalArgumentException("Expected one cases TSV file");
        Set<String> cases = new HashSet<>();
        for (String line : Files.readAllLines(Path.of(args[0]))) {
            String[] fields = line.split("\t", -1);
            if (fields.length != 4 || !cases.add(fields[0])) {
                throw new IllegalArgumentException("Malformed or duplicate case");
            }
            String mode = fields[2];
            if (!Set.of("additive", "reliability").contains(mode)) {
                throw new IllegalArgumentException("Unknown mode");
            }
            int count = Integer.parseInt(fields[1]);
            if (count < 1 || count > 2048) throw new IllegalArgumentException("Vertex count");
            Set<Integer> nodes = new LinkedHashSet<>();
            for (int i = 0; i < count; i++) nodes.add(i);
            List<Arc<Integer, Edge>> arcs = new ArrayList<>();
            if (!fields[3].isEmpty()) {
                for (String entry : fields[3].split(";", -1)) {
                    String[] edge = entry.split(",", -1);
                    if (edge.length != 4) throw new IllegalArgumentException("Malformed edge");
                    BigDecimal weight = new BigDecimal(edge[3]);
                    if (weight.signum() < 0 || (mode.equals("reliability")
                            && weight.compareTo(BigDecimal.ONE) > 0)) {
                        throw new IllegalArgumentException("Weight outside mode bounds");
                    }
                    arcs.add(new Arc<>(edge[0], Integer.valueOf(edge[1]), Integer.valueOf(edge[2]),
                            new Edge(edge[0], weight)));
                }
            }
            DirectedPaths<Integer, Edge> graph = new DirectedPaths<>(nodes, arcs);
            List<Edge> path = graph.best(0, count - 1, node -> BigDecimal.ZERO,
                    (cost, edge) -> extend(mode, cost, edge.weight()));
            BigDecimal cost = BigDecimal.ZERO;
            if (path != null) {
                for (Edge edge : path) cost = extend(mode, cost, edge.weight());
            }
            String keys = path == null ? "NULL" : path.isEmpty() ? "-"
                    : String.join(",", path.stream().map(Edge::key).toList());
            System.out.println(fields[0] + "\t" + (path == null ? "NULL" : cost.toPlainString())
                    + "\t" + keys);
        }
    }

    /** These are caller-provided labels, matching the two current consumers, not a second search. */
    private static BigDecimal extend(String mode, BigDecimal cost, BigDecimal weight) {
        return mode.equals("reliability")
                ? BigDecimal.ONE.subtract(BigDecimal.ONE.subtract(cost).multiply(weight))
                : cost.add(weight);
    }
}

import ai.aetherion.server.OrToolsProcess;
import ai.aetherion.server.PortfolioProblem;
import ai.aetherion.server.PortfolioRow;
import ai.aetherion.server.PortfolioScore;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.IntStream;

/** Read the packaged Kotlin classes directly. Exit on the first disagreement. */
public final class PortfolioProbe {
    private static void require(boolean condition, String error) {
        if (!condition) throw new IllegalStateException(error);
    }

    private static List<Integer> indexes(JsonNode data) {
        var result = new ArrayList<Integer>();
        for (var item : data) {
            require(item.isInt(), "Expected integer index");
            result.add(item.intValue());
        }
        return result;
    }

    private static void verify(PortfolioProblem p, List<Integer> indexes, PortfolioScore optimum) {
        require(indexes != null && p.accepts(indexes), "Result missing or inadmissible");
        require(p.score(indexes).equals(optimum), "Solver returned a different score");
    }

    public static void main(String[] args) throws Exception {
        require(args.length == 2 && Path.of(args[1]).isAbsolute(), "Pass cases.jsonl and absolute Python path");
        var solver = new OrToolsProcess(args[1]);
        var mapper = new ObjectMapper();
        int cases = 0, tested = 0, accepted = 0, saturated = 0, processes = 0;
        try (var stream = Files.newBufferedReader(Path.of(args[0]))) {
            for (String line; (line = stream.readLine()) != null;) {
                var entry = mapper.readTree(line);
                require(entry.required("case").intValue() == cases, "Out-of-order case");
                var problem = entry.required("problem");
                var rows = new ArrayList<PortfolioRow>();
                for (var r : problem.required("rows")) {
                    rows.add(new PortfolioRow(r.get(0).intValue(), r.get(1).intValue(), r.get(2).intValue()));
                }
                require(!rows.isEmpty() && rows.size() <= 10, "Unexpected sample size");
                var p = new PortfolioProblem(rows, problem.required("limit").intValue(), problem.required("familyLimit").intValue());
                var score = indexes(entry.required("oracle"));
                var optimum = new PortfolioScore(score.get(0), score.get(1), score.get(2), score.get(3));
                verify(p, indexes(entry.required("response").required("indexes")), optimum);
                var masks = entry.required("legal_masks");
                int legal = 0, ties = 0;
                for (int mask = 0; mask < 1 << rows.size(); ++mask) {
                    var picked = new ArrayList<Integer>();
                    for (int i = 0; i < rows.size(); ++i) if ((mask & (1 << i)) != 0) picked.add(i);
                    ++tested;
                    var valid = p.accepts(picked);
                    var reference = masks.get(Integer.toString(mask));
                    require(valid == (reference != null), "Subset admissibility differs");
                    if (valid) {
                        var actual = p.score(picked);
                        require(indexes(reference).equals(List.of(actual.getFamilies(), actual.getTopics(),
                                actual.getCount(), actual.getOrder())), "Subset score differs");
                    }
                    if (p.saturated(picked)) {
                        require(valid && p.score(picked).equals(optimum), "Unsafe early return");
                        ++saturated;
                    }
                    if (!valid) continue;
                    ++legal;
                    int result = p.score(picked).compareTo(optimum);
                    require(result <= 0, "Better Kotlin subset exists");
                    if (result == 0) ++ties;
                }
                require(legal == masks.size() && legal == entry.required("legal_subsets_examined").intValue(), "Legal count differs");
                require(ties == entry.required("equally_optimal_sets").intValue(), "Tie count differs");
                require(!p.accepts(List.of(0, 0)) && !p.accepts(List.of(rows.size())), "Invalid references accepted");
                accepted += legal;
                if (cases < 6) {
                    verify(p, solver.solve(p), optimum);
                    ++processes;
                }
                ++cases;
            }
        }
        require(cases == 1024 && accepted == 46650, "Expected the complete default sample");
        // At most one per family. Earliest index per family uniquely minimizes the rank sum.
        // Vary the width of the first family to cover substantial redundancy at the 64-row cap.
        for (int width = 1; width <= 53; width += 4) {
            var rows = new ArrayList<PortfolioRow>();
            for (int i = 0; i < 64; ++i) {
                rows.add(new PortfolioRow(i < width ? 0 : 1 + (i - width) % 11, i % 5, i));
            }
            var problem = new PortfolioProblem(rows, 12, 1);
            var expected = IntStream.concat(IntStream.of(0), IntStream.range(width, width + 11)).boxed().toList();
            require(expected.equals(solver.solve(problem)), "Failed the exact 64-row case at width " + width);
            ++processes;
        }
        // Two different legal optima tie at index sum 3. Repeated identities span families.
        var tied = new ArrayList<>(List.of(new PortfolioRow(0, 0, 0), new PortfolioRow(1, 0, 0),
                new PortfolioRow(0, 0, 1), new PortfolioRow(1, 0, 1)));
        while (tied.size() < 64) tied.add(tied.get(0));
        var ties = new PortfolioProblem(tied, 2, 1);
        verify(ties, solver.solve(ties), new PortfolioScore(2, 2, 2, -3));
        ++processes;

        // The third distinct (family, topic) pair outranks an earlier repeated topic.
        var topics = new ArrayList<>(List.of(new PortfolioRow(0, 0, 0), new PortfolioRow(0, 0, 1),
                new PortfolioRow(0, 1, 2), new PortfolioRow(1, 0, 3)));
        while (topics.size() < 64) topics.add(new PortfolioRow(0, 0, topics.size()));
        var coverage = new PortfolioProblem(topics, 3, 2);
        require(List.of(0, 2, 3).equals(solver.solve(coverage)), "Topic coverage lost");
        ++processes;

        // The first 53 rows all refer to one identity. Only the first covers the missing family.
        var conflict = new ArrayList<PortfolioRow>();
        for (int i = 0; i < 53; ++i) conflict.add(new PortfolioRow(i == 0 ? 0 : 1, i, 0));
        for (int i = 1; i <= 11; ++i) conflict.add(new PortfolioRow(i, 0, i));
        var repeated = new PortfolioProblem(conflict, 12, 12);
        var unique = IntStream.concat(IntStream.of(0), IntStream.range(53, 64)).boxed().toList();
        require(unique.equals(solver.solve(repeated)), "Duplicate identity lost a family");
        ++processes;
        System.out.printf("PASS cases=%d checked=%d legal=%d saturated=%d solverProcesses=%d%n",
                cases, tested, accepted, saturated, processes);
    }
}

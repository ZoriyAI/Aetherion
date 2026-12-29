"""Small synthetic cases for relations that cannot be reached legally in Kotlin."""
import json
import tempfile
import unittest
from pathlib import Path

import reference


class ReferenceTest(unittest.TestCase):
    def setUp(self):
        # Keep the proof directory. No existing source tree is used or changed.
        self.root = Path(tempfile.mkdtemp(prefix="aetherion-reference-"))
        self.data = self.root / "types.tsv"
        (self.root / "scripts").mkdir()
        self.index = self.root / "scripts/pages.json"

    def compile_graph(self, edges):
        lines, pages = [], []
        for i, (key, parents, fields) in enumerate(edges):
            path = self.root / str(i) / "index.html"
            path.parent.mkdir()
            path.write_text(key, encoding="utf-8")
            pages.append(dict(description=key, location=f"{i}/index.html", name=key))
            lines.append(f"rules\t{key}\tRules.kt\t{i + 1}\tclass\tdoc\t{parents}\t{fields}\t")
        self.index.write_text(json.dumps(pages), encoding="utf-8")
        self.data.write_text("\n".join(lines), encoding="utf-8")
        return reference.build(self.data, self.root)[0]

    def test_diamond_keeps_both_parents_and_distinct_equal_short_names(self):
        rows = self.compile_graph([("Base", "", ""), ("a.Name", "Base", ""), ("b.Name", "Base", ""),
                                   ("Leaf", "a.Name,b.Name", "")])
        self.assertEqual(rows["Base"]["children"], ["a.Name", "b.Name"])
        self.assertEqual(rows["Leaf"]["bases"], ["a.Name", "b.Name"])
        self.assertEqual(rows["Leaf"]["fields"], [])

    def test_cyclic_fields_are_not_a_cycle_in_inheritance(self):
        rows = self.compile_graph([("A", "", "B"), ("B", "", "A")])
        self.assertEqual(rows["A"]["holders"], ["B"])
        self.assertEqual(rows["B"]["children"], [])

    def test_illegal_cycle_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "Circular inheritance"):
            self.compile_graph([("X", "Y", ""), ("Y", "X", "")])

    def test_missing_project_parent_is_not_an_external_type(self):
        with self.assertRaisesRegex(ValueError, "Unresolved bases"):
            self.compile_graph([("A", "ai.aetherion.domain.Missing", "")])

    def test_missing_dokka_page_is_an_error(self):
        self.compile_graph([("X", "", "")])
        self.index.write_text("[]", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "Missing Dokka"):
            reference.build(self.data, self.root)

    def test_inline_kdoc_is_data(self):
        output = reference.render({"A": "</script><b>"}, [], "/*TYPE_MAP*/")
        self.assertNotIn("<", output)
        self.assertEqual(json.loads(output)[0]["A"], "</script><b>")


if __name__ == "__main__":
    unittest.main()

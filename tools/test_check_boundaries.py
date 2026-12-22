"""Tests check-boundaries.sh on a small copy: python3 -I tools/test_check_boundaries.py"""
import shutil, subprocess, tempfile, unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
FILES = ["chthonios-context-agents-server/src/live/tasks.ts", "chthonios-context-agents-server/deploy/a.md",
         "chthonios-context-agents-server/examples/a.md", "chthonios-context-agents/src/mcp/tools/requests.js",
         "chthonios-context-agents/skills/secretary/SKILL.md", "chthonios-context/agent/index.md"]
TASKS, REQUESTS = FILES[0], FILES[3]


class Boundaries(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.praxes = self.root / "chthonios-context-praxes"
        shutil.copytree(REPO, self.praxes, ignore=shutil.ignore_patterns(".git"))
        for f in FILES:
            (self.root / f).parent.mkdir(parents=True, exist_ok=True)
            (self.root / f).write_text("general words\n")

    def check(self, code, says):
        r = subprocess.run([self.praxes / "check-boundaries.sh"], capture_output=True, text=True)
        self.assertEqual(r.returncode, code, r.stdout + r.stderr)
        self.assertIn(says, r.stdout + r.stderr)

    def test_clean(self):
        self.check(0, "0 not allowed")

    def test_words_inside_identifiers(self):
        for leak in ["record_verdict", "corpus_summary", "claimId", "checkClaim()", "write_statement", "writeStatement", "check-corpus"]:
            with self.subTest(leak):
                (self.root / REQUESTS).write_text(f"const x = {leak};\n")
                self.check(1, "1 not allowed")

    def test_an_allowed_word_does_not_cover_the_rest_of_its_line(self):
        (self.root / TASKS).write_text("const verdict = verdictOf(answer);\n")
        self.check(0, "0 not allowed")
        (self.root / TASKS).write_text("if (task === 'check-claim') verdict = corpus.ledger;\n")
        self.check(1, "1 not allowed")

    def test_a_check_that_cannot_run_says_so(self):
        rules = self.praxes / "boundaries.txt"
        before = rules.read_text()
        rules.write_text(before + "word corpus claims?(\n")
        self.check(2, "bad pattern")
        rules.write_text(before)
        shutil.rmtree(self.root / "chthonios-context/agent")
        self.check(2, "missing")

    def test_a_praxis_without_personas_or_skills(self):
        shutil.rmtree(self.praxes / "poetry/personas")
        shutil.rmtree(self.praxes / "poetry/skills")
        self.check(0, "0 not allowed")


unittest.main()

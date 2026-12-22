#!/usr/bin/env bash
# Searches the machinery for each praxis's words: its task, persona, task skill and kit tool names, and the words in
# boundaries.txt. The machinery should know no praxis. Prints the allowed hits by reason, then each other hit.
# Exits 1 if a hit isn't allowed, and 2 if the check can't run: a missing path, a bad pattern or an unreadable line.
#   ./check-boundaries.sh [folder that holds the repositories]    default: the folder beside this repository
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
exec python3 -I - "$here" "${1:-$here/..}" <<'PY'
import re, sys
from pathlib import Path

here, root = Path(sys.argv[1]), Path(sys.argv[2]).resolve()
# The request path. The rest of the agent server's src/ is older offline machinery, and the kit tools for corpora are
# general reading tools over the pack's vocabularies.
PATHS = """
chthonios-context-agents-server/src/live
chthonios-context-agents-server/deploy
chthonios-context-agents-server/examples
chthonios-context-agents/src/mcp/tools/requests.js
chthonios-context-agents/skills/secretary
chthonios-context/agent
""".split()

def stop(message):
    print(message, file=sys.stderr)
    sys.exit(2)

def pattern(text, flags=0):
    try:
        return re.compile(text, flags)
    except re.error as e:
        stop(f"boundaries.txt: bad pattern {text!r}: {e}")

# Splits identifiers into words, so checkClaim, claimId and record_verdict each show the words they hold.
def split(text):
    text = re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", text)
    return re.sub(r"([A-Z])([A-Z][a-z])", r"\1 \2", text).replace("_", " ")

words, allows = {}, []
for line in (here / "boundaries.txt").read_text().splitlines():
    if not line.strip() or line.startswith("#"):
        continue
    kind, _, rest = line.partition(" ")
    if kind == "word" and " " in rest:
        praxis, _, word = rest.partition(" ")
        pattern(word)
        words.setdefault(praxis, []).append(word)
    elif kind == "allow" and rest.count(" | ") >= 2:
        path, _, rest = rest.partition(" | ")
        allowed, _, reason = rest.rpartition(" | ")
        allows.append([path.strip(), pattern(allowed.strip(), re.I), reason, 0])
    else:
        stop(f"boundaries.txt: can't read {line!r}")

praxes = {}
for manifest in sorted(here.glob("*/praxis.yaml")):
    folder = manifest.parent
    names = set(re.findall(r"^    (?:task|tool|record): *([\w-]+)", (folder / "routes.yaml").read_text(), re.M))
    for part in ("personas", "skills"):
        names |= {p.name for p in folder.glob(part + "/*") if p.is_dir()}
    parts = [re.sub(r"[-_]", "[- ]", n) for n in sorted(names)] + words.pop(folder.name, [])
    if not parts:
        stop(f"{folder.name} has no names to look for")
    praxes[folder.name] = pattern(r"\b(?:" + "|".join(parts) + r")\b", re.I)
if words:
    stop(f"boundaries.txt: no praxis {', '.join(words)}")

files = []
for p in PATHS:
    at = root / p
    if not at.exists():
        stop(f"missing: {at}")
    files += [at] if at.is_file() else sorted(f for f in at.rglob("*") if f.is_file())

total, left = 0, []
for file in files:
    name = file.relative_to(root).as_posix()
    for number, line in enumerate(file.read_text(errors="replace").splitlines(), 1):
        for praxis, look in praxes.items():
            if not look.search(split(line)):
                continue
            total += 1
            # An allowance covers only the words it matches. Any other praxis word on the line is still a hit.
            rest, used = line, []
            for allow in allows:
                if (name + "/").startswith(allow[0].rstrip("/") + "/") and allow[1].search(rest):
                    rest = allow[1].sub(" ", rest)
                    used.append(allow)
            if look.search(split(rest)):
                left.append(f"{praxis}: {name}:{number}:{line}"[:220])
            elif used:
                used[0][3] += 1

for path, allowed, reason, count in allows:
    print(f"allowed {count} in {path}: {reason}" if count else f"unused allowance: {path} | {allowed.pattern} | {reason}")
print(*left, sep="\n", end="\n" if left else "")
print(f"{total} hits, {len(left)} not allowed")
sys.exit(1 if left else 0)
PY

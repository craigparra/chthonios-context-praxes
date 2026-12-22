#!/usr/bin/env bash
# Searches the machinery for each praxis's words: its task, persona and task skill names, and the words in
# boundaries.txt. The machinery should know no praxis. Prints each hit, then the allowed ones by reason.
# Exits 1 if a hit isn't allowed, and 2 if a path to search is missing.
#   ./check-boundaries.sh [folder that holds the repositories]    default: the folder beside this repository
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "${1:-$here/..}" && pwd)
# The request path. The rest of the agent server's src/ is older offline machinery, and the kit tools for corpora are
# general reading tools over the pack's vocabularies.
paths=(
  chthonios-context-agents-server/src/live
  chthonios-context-agents-server/deploy
  chthonios-context-agents-server/examples
  chthonios-context-agents/src/mcp/tools/requests.js
  chthonios-context-agents/skills/secretary
  chthonios-context/agent
)
cd "$root"
for p in "${paths[@]}"; do [ -e "$p" ] || { echo "missing: $root/$p" >&2; exit 2; }; done

hits=$(mktemp); trap 'rm -f "$hits" "$hits.left"' EXIT
for manifest in "$here"/*/praxis.yaml; do
  dir=$(dirname "$manifest"); praxis=$(basename "$dir")
  names=$({ sed -n 's/^    task: *//p' "$dir/routes.yaml"; ls "$dir/personas" "$dir/skills" 2>/dev/null | grep -E '^[a-z0-9-]+$'; } | sort -u | paste -sd '|' -)
  words=$(sed -n "s/^word $praxis //p" "$here/boundaries.txt" | paste -sd '|' -)
  { grep -rniwE "$names${words:+|$words}" "${paths[@]}" || true; } | sed "s/^/$praxis: /" >> "$hits"
done

total=$(wc -l < "$hits" | tr -d ' ')
cp "$hits" "$hits.left"
while IFS='|' read -r path rest; do
  path=$(echo "${path#allow }" | xargs)
  reason=${rest##*|}; pattern=${rest%|*}; pattern=${pattern# }; pattern=${pattern% }
  before=$(wc -l < "$hits.left")
  awk -v path="$path" -v pattern="$pattern" '{
    line = $0; sub(/^[^:]*: /, "", line); text = line; sub(/^[^:]*:[0-9]+:/, "", text)
    if (index(line, path) == 1 && text ~ pattern) next; print }' "$hits.left" > "$hits.next"
  mv "$hits.next" "$hits.left"
  n=$((before - $(wc -l < "$hits.left")))
  if [ "$n" -gt 0 ]; then echo "allowed $n in $path:$reason"; else echo "unused allowance: $path |$rest"; fi
done < <(grep '^allow ' "$here/boundaries.txt" || true)

left=$(wc -l < "$hits.left" | tr -d ' ')
cut -c1-220 "$hits.left"
echo "$total hits, $left not allowed"
[ "$left" -eq 0 ]

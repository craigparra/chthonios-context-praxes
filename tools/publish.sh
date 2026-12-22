#!/bin/sh
# Publishes the kit items a praxis uses that this repository holds, and prints each version for a person to release.
# It never releases. Usage: tools/publish.sh PRAXIS [chth-ctx options such as --profile NAME or --base URL]
# An item that changed revises its newest version, which the kit asks for by name. Set REVISE=1 to give it, once you
# know that version came from this repository. CHTH_CTX is the toolkit command to run. Default: chth-ctx.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
praxis=${1:?usage: tools/publish.sh PRAXIS [--profile NAME] [--base URL]}
shift
OPTIONS="$*"
manifest="$here/$praxis/praxis.yaml"
[ -f "$manifest" ] || { echo "no $manifest" >&2; exit 2; }
chth_ctx=${CHTH_CTX:-chth-ctx}
change=${CHANGE:-"Publish for praxis $praxis"}

# Each "- Kind/name" line under uses. Task skills go last, after the items they require.
items=$(sed -n '/^    uses:/,/^    [a-z]/s/^      - \([A-Za-z]*\)\/\([a-z0-9-]*\)$/\1 \2/p' "$manifest")
{ printf '%s\n' "$items" | grep -v ' task-'; printf '%s\n' "$items" | grep ' task-'; } |
while read -r kind name; do
  if [ "$kind" = PersonaProfile ]; then
    dir="$here/$praxis/personas/$name"; main=PERSONA.md
  elif [ -d "$here/$praxis/skills/$name" ]; then
    dir="$here/$praxis/skills/$name"; main=SKILL.md
  else
    dir="$here/shared/skills/$name"; main=SKILL.md
  fi
  if [ ! -f "$dir/$main" ]; then
    echo "$kind/$name: not in this repository, so not published" >&2
    continue
  fi
  # requires: [A/b, C/d] in the front matter.
  requires=$(sed -n '2,/^---$/s/^requires: *\[\(.*\)\]$/\1/p' "$dir/$main" | tr ',' ' ')
  if [ -z "$requires" ] && sed -n '2,/^---$/p' "$dir/$main" | grep '^requires:' | grep -qv '^requires: *\[ *\]$'; then
    echo "$dir/$main: write requires on one line, as requires: [Kind/name]" >&2; exit 2
  fi
  set --
  for r in $requires; do set -- "$@" --requires "$r"; done
  echo "== $kind/$name"
  # shellcheck disable=SC2086 # the command and the options are words, such as --profile demo
  publish() { $chth_ctx kit publish "$dir" --name "$name" --type "$kind" "$@" --change "$change" $OPTIONS 2>&1; }
  if said=$(publish "$@"); then printf '%s\n' "$said"; continue; fi
  newest=$(printf '%s\n' "$said" | sed -n "s/.*the newest is \($name-[0-9a-f]\{12\}\).*/\1/p")
  if [ -z "$newest" ] || [ -z "${REVISE:-}" ]; then
    printf '%s\n' "$said" >&2
    [ -z "$newest" ] || echo "Set REVISE=1 to publish it as a revision of $newest" >&2
    exit 1
  fi
  # A revision inherits what is left out, so an item that requires nothing now has to say so.
  [ $# -gt 0 ] || set -- --clear-requires
  publish "$@" --revises "$newest"
done
echo "Release each version above that you have checked: $chth_ctx kit release VERSION --reason TEXT"

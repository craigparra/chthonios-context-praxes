# chthonios-context-praxes

Praxes for the Chthonios agents. Each folder is one area of agent work that a person can ask for through the
secretary.

| Praxis | Tasks |
|---|---|
| [`poetry`](poetry/) | `poetry-draft`, `poetry-review` and `poetry-revise`: a writer-in-residence drafts and revises poems, and an editor reviews them |
| [`corpus`](corpus/) | `check-corpus`, `evidence-check` and `ledger-field`: checkers judge whether claims say what their source says, and leave nothing out |
| [`bodies`](bodies/) | `write-bodies`: a model writes a flow node's body several times over, the package's own judge tries each, and the best goes on the binding's branch. The agent server needs [the language's tools](../chthonios-context-agents-server/docs/container.md#judge-bodies-here) and the delivery repository |
| [`delivery`](delivery/) | `deliver-flow`: puts the package a flow and its binding emit on the binding's own branch of a git repository. It has no skill and calls no model, so there is nothing to publish or release: install it. The agent server's environment names the repository |

`shared/skills/` holds skills that more than one praxis may use: `fiction-writing-poetry` and `give-feedback`.

## Install a praxis

You need the toolkit, `@chthonios/context-agents`, with a profile for the Chthonios server.

1. Publish its kit items. The script prints each version.

   ```sh
   tools/publish.sh poetry --profile demo
   ```

   To publish a change to an item, set `REVISE=1`.

2. Release each version you have checked: `chth-ctx kit release <version> --reason "<why>"`.
3. Install it. Try `--dry-run` first.

   ```sh
   chth-ctx praxis install poetry --profile demo --dry-run
   chth-ctx praxis install poetry --profile demo
   ```

`chth-ctx praxis status poetry` shows what it uses and whether each item is released.

## Check the boundaries

The agent server, the toolkit's request tools and the pack's `agent` vocabulary know no praxis. `check-boundaries.sh`
searches them for each praxis's words, in the repositories beside this one or in the folder you give it.

```sh
./check-boundaries.sh [folder]
```

It takes task, persona and task skill names from each praxis's folder, and the other words from
[`boundaries.txt`](boundaries.txt), which also holds each allowed hit with its reason. An allowance covers only the
words it matches. It exits 1 on any other hit, and 2 if it can't run. `python3 -I tools/test_check_boundaries.py` tests it.

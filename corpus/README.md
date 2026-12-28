# The corpus praxis

Checks that a corpus's claims say what their source says, and that they leave nothing out.

| Task | Takes | Does |
|---|---|---|
| `check-corpus` | The corpus's `Corpus` | Checks every claim and claimed unit that has no current `Verdict`, stores a `Verdict` for each, and answers with a summary |
| `evidence-check` | A `Statement` | Judges whether it says what its evidence says |
| `ledger-field` | A `Statement` | Finds the order field Ledger reads. An example |

A check of a corpus splits into one `check-claim` or `check-unit` request for each claim and unit. Each makes three model
calls. When all have a result, the rule `check-completion` asks for `summarise-check`, whose answer is the check's.

The kit tools `corpus_work`, `write_claim`, `write_unit`, `write_statement`, `record_verdict` and `corpus_summary` come
with the toolkit. They read the corpus and write claims out in code, so a model never retells what it judges.

## The check as a flow

[`flows.yaml`](flows.yaml) describes the check as two flows. `corpus-check` lists what to judge, runs `check-item` for
each claim and unit, gathers the results at `check-completion`, and hands the summary to a person. `check-item` is
what happens to one item. Each node says what it takes and gives, and names the route or rule that implements it.

The flow service checks that the two flows hold together. From [`chthonios-context-flow-server`](https://github.com/craigparra/chthonios-context-flow-server):

```sh
.venv/bin/python -I tools/flow_resources.py --file ../chthonios-context-praxes/corpus/flows.yaml > /tmp/corpus-flows.json
docker run --rm -v /tmp:/work chthonios/context-flow-server:local check /work/corpus-flows.json
```

Both flows are `open`: the structure is right, and three obligations are neither proved nor refuted yet.

## Before you install it

A server that ran the checks before this praxis has the same routes and rule without a `praxis` label. The install
refuses and names them. Delete them first: the routes `check-corpus`, `check-claim`, `check-unit`, `summarise-check`,
`ledger-field` and `evidence-check` in `context-requests`, and the rule set `check-completion` and rule session
`agent-checks` in `agent`.

`open_work` shows a check from before this praxis as running for good, because its answer is named
`result-<check>-summary`. To close it, write an Event `result-<check>-final` with the same `spec` and the labels
`part-of: <check>` and `step: final`.

## Try it

[`demo/ledger.yaml`](demo/ledger.yaml) holds two Statements for `ledger-field` and `evidence-check`. The second claims
more than its evidence shows.

Test the rule on a development server that has the praxis. It refuses port 8080.

```sh
python3 -I corpus/test/check-completion.py --server http://127.0.0.1:18080/iac
```

The scripts that measure the judges are in `chthonios-context-agents-server/measure/`.

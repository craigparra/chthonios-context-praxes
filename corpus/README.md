# The corpus praxis

Checks that a corpus's claims say what their source says, and that they leave nothing out. Takes a new version of a
source into its corpus, with nobody involved after the upload.

| Task | Takes | Does |
|---|---|---|
| `check-corpus` | The corpus's `Corpus` | Checks every claim and claimed unit that has no current `Verdict`, stores a `Verdict` for each, and answers with a summary |
| `update-corpus` | A source member, with the uploaded file's name as its `part` | Turns the passages that changed into claims, stores the new version, checks the corpus and reports on it |
| `evidence-check` | A `Statement` | Judges whether it says what its evidence says |
| `ledger-field` | A `Statement` | Finds the order field Ledger reads. An example |

A check of a corpus splits into one `check-claim` or `check-unit` request for each claim and unit. Each makes three model
calls. When all have a result, the rule `check-completion` asks for `summarise-check`, whose answer is the check's.

When the summary has a result, the rule asks for `report-corpus`, after every check. That request is a row of its own in
`open_work`, and its answer is the report. The step waits for eval first. It keeps the report as the document
`<corpus>.report.json` in the corpus's namespace, in place of the last one, and the next report is compared with it.

The kit tools `corpus_work`, `write_claim`, `write_unit`, `write_statement`, `record_verdict`, `corpus_summary`,
`keep_report`, `update_work`, `passage_brief` and `finish_update` come with the toolkit. They read the corpus and write
claims out in code, so a model never retells what it judges.

## A new version of a source

```sh
chth-ctx corpus update <namespace> <member> <file>
```

The command uploads the file and requests `update-corpus`. If an earlier update stopped part way, that one is finished
first. Then:

1. `update-corpus` splits into one `ingest-passages` request for each run of changed passages. Each makes one model call.
   A model that gives an unusable reply is asked once more.
2. When all have a result, the rule asks for `finish-update`. If nothing changed, it asks at once. This step checks each
   answer, stores the new version, gives it to the member last, and requests `check-corpus`.
3. The check runs, and its report follows.

A passage that failed, such as at the daily limit, has a result too. It becomes a gap with the reason, and holds nothing
up. Give the same file again to have only the passages that failed asked about again.

`open_work` shows how far an update is:

| It shows | Means | Do |
|---|---|---|
| `running`, with fewer `finished` than `total` | Some passages have no result yet. If it stays so, the agent server is stopped or can't write results. The member still has the old version | Start the agent server. It takes an open request for 7 days. After that, run the command again |
| `running`, with all `finished` | `finish-update` is at work, or its request was lost. It can take 10 minutes | If it stays so, write the Event `result-<request>` again, unchanged |
| `failed` | The update stopped, and `failure` says at which step | Run the command again with the same file. It goes on from what is stored |

`open_work` doesn't list the passages one by one. The Event `result-<request>` has their names in `items`, and each one's
result is `result-<item>`.

## The check as a flow

[`flows.yaml`](flows.yaml) describes the check as two flows. `corpus-check` lists what to judge, runs `check-item` for
each claim and unit, gathers the results at `check-completion`, and hands the summary to a person. `check-item` is
what happens to one item. Each node says what it takes and gives, and names the route or rule that implements it.

The flow service checks that the two flows hold together. From [`chthonios-context-flow-server`](https://github.com/craigparra/chthonios-context-flow-server):

```sh
.venv/bin/python -I tools/flow_resources.py --file ../chthonios-context-praxes/corpus/flows.yaml > /tmp/corpus-flows.json
docker run --rm -v /tmp:/work chthonios/context-flow-server:local check /work/corpus-flows.json
```

Both flows are `open`: the structure is right, and three obligations are neither proved nor refuted yet. The report
after a check, and the update of a source, aren't in the flows.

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

Test the rules on a development server that has the praxis. It refuses port 8080.

```sh
python3 -I corpus/test/check-completion.py --server http://127.0.0.1:18080/iac
```

The scripts that measure the judges are in `chthonios-context-agents-server/measure/`.

# chthonios-context-praxes: agent guide

This repository holds praxes. A praxis is one area of agent work, such as poetry or the checks of a corpus: the personas and
skills it uses, and the routes that offer its tasks to people. The agent server knows no praxis. It does what the
routes say, so a praxis is added by installing it, with nothing to build or restart.

| Folder | Holds |
|---|---|
| `<praxis>/` | One praxis: `praxis.yaml`, `routes.yaml`, an optional `rules.yaml`, and its own `personas/` and `skills/` |
| `shared/skills/` | Skills more than one praxis uses |
| `tools/` | `publish.sh`, which publishes a praxis's kit items, and the test of `check-boundaries.sh` |
| `check-boundaries.sh`, `boundaries.txt` | The check that the machinery holds no praxis's words. Run it after a change to a praxis or the machinery |

## Rules

- **No code in a praxis,** except the tests of its rules. A praxis is YAML and Markdown. Machinery belongs in `chthonios-context-agents-server` (the agent server)
  or `chthonios-context-agents` (the toolkit).
- **A task skill is `task-<name>`.** It requires exactly one persona, and any craft skills it needs. List them in its
  front matter as `requires:`, which `tools/publish.sh` reads.
- **A skill shared by two praxes moves to `shared/skills/`.** Skills carry no praxis label.
- **Only a person releases.** `tools/publish.sh` publishes and prints each version. Releasing is a separate decision,
  made with `chth-ctx kit release`. On the demo stack (`http://127.0.0.1:18080/iac`) an agent may release.
- **A tool route takes only the refs its `args` read.** `context.refs.0.name` reads one, so a request with two is refused.
- **Install with the toolkit:** `chth-ctx praxis install <praxis> [--dry-run]`. It refuses while an item is unreleased.
- **Craig's own Chthonios on port 8080 is read-only.**

[The toolkit's praxis page](../chthonios-context-agents/docs/praxis.md) explains the `Praxis` kind and the commands.

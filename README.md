# chthonios-context-praxes

Praxes for the Chthonios agents. Each folder is one area of agent work that a person can ask for through the
secretary.

| Praxis | Tasks |
|---|---|
| [`poetry`](poetry/) | `poetry-draft`, `poetry-review` and `poetry-revise`: a writer-in-residence drafts and revises poems, and an editor reviews them |

`shared/skills/` holds skills that more than one praxis may use: `fiction-writing-poetry` and `give-feedback`.

## Install a praxis

You need the toolkit, `@chthonios/context-agents`, with a profile for the Chthonios server.

1. Publish its kit items. The script prints each version.

   ```sh
   tools/publish.sh poetry --profile demo
   ```

2. Release each version you have checked: `chth-ctx kit release <version> --reason "<why>"`.
3. Install it. Try `--dry-run` first.

   ```sh
   chth-ctx praxis install poetry --profile demo --dry-run
   chth-ctx praxis install poetry --profile demo
   ```

`chth-ctx praxis status poetry` shows what it uses and whether each item is released.

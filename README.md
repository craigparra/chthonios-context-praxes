# chthonios-context-praxes

A praxis is a set of tasks that agents can do for you, such as writing a poem or checking a context graph against its
source. This repository holds praxes for [Chthonios](https://github.com/craigparra/chthonios), a server that stores
resources and context graphs.

Each praxis is a folder of YAML and Markdown: the routes that offer its tasks, and the personas and skills a model follows.
You install it on a Chthonios server, then ask
[the secretary](https://github.com/craigparra/chthonios-context-agents/blob/main/docs/secretary.md), a skill in your own CLI
session, for a task. The [agent server](https://github.com/craigparra/chthonios-context-agents-server) does the work.

## Start

Install `poetry`, which has a poem written, reviewed and revised. You need:

- A running stack.
  [Run the whole stack](https://github.com/craigparra/chthonios-context-agents-server/blob/main/deploy/README.md) starts one.
- The [toolkit](https://github.com/craigparra/chthonios-context-agents)'s command, `chth-ctx`. To get it, run
  `npm install -g @chthonios/context-agents@next`.
- [A profile](https://github.com/craigparra/chthonios-context-agents/blob/main/docs/configure.md) for that stack. These
  steps call the profile `demo`.

1. From the root of this repository, publish the praxis's personas and skills. The script prints the version of each.

   ```sh
   tools/publish.sh poetry --profile demo
   ```

2. Read each one, then release it. **A released skill tells a model what to do,** so release only what you have read.

   ```sh
   chth-ctx kit release <version> --reason "Reviewed" --profile demo
   ```

3. Install the praxis. To see what would change first, add `--dry-run`.

   ```sh
   chth-ctx praxis install poetry --profile demo
   ```

   If an item isn't released, this installs nothing and prints the commands that release it.

4. Check it. Each item says `"released": true`, and `routes` lists the three tasks.

   ```sh
   chth-ctx praxis status poetry --profile demo
   ```

Then ask in your CLI session.

> Secretary, have a short poem written about the first frost.

To take the praxis away, run `chth-ctx praxis remove poetry --profile demo`.

The Chthonios repositories are pre-release and move together. Changes break things, so use the newest of each.

## The praxes

| Praxis | Does | Also needs |
|--------|------|------------|
| [`poetry`](poetry/) | Writes a poem, reviews it as an editor and revises it | |
| [`corpus`](corpus/README.md) | Checks that a corpus's claims say what their source says, and leave nothing out. Takes a new version of a source into its corpus | A corpus [ingested with the toolkit](https://github.com/craigparra/chthonios-context-agents/blob/main/docs/context-graph.md) |
| [`delivery`](delivery/) | Puts the code generated from a flow on its own branch of a git repository. It calls no model | The flow service and a git repository |
| [`bodies`](bodies/) | Has a model write the code for a step that a flow leaves open. Examples judge several versions, and the best goes on the branch | The flow service, a git repository and the judge's tools |

The [flow service](https://github.com/craigparra/chthonios-context-flow-server) has a published image, `chthonios/context-flow-server`.
The agent server's [Compose file](https://github.com/craigparra/chthonios-context-agents-server/blob/main/deploy/compose.yml) runs it for you.

> **`bodies` runs code that a model wrote,** in the container that holds the agent server's keys. Read
> [Judge bodies here](https://github.com/craigparra/chthonios-context-agents-server/blob/main/docs/container.md#judge-bodies-here)
> before you install it.

## Write a praxis

Start from a copy of `poetry`.

| File | Holds |
|------|-------|
| `praxis.yaml` | Its name, its description and the personas and skills it uses |
| `routes.yaml` | Its tasks: what each takes, and the tool, skill and persona it uses |
| `rules.yaml` | Optional. What happens when every part of a split task has a result |
| `personas/`, `skills/` | What a model is told |

Put a skill that several praxes use in `shared/skills/`. To publish a change to an item you published before, run
`tools/publish.sh` with `REVISE=1` set.

The agent server and the toolkit should know no praxis. `./check-boundaries.sh` searches them for each praxis's words. It
needs `chthonios-context`, `chthonios-context-agents` and `chthonios-context-agents-server` checked out beside this
repository. It exits 1 if it finds a word that [`boundaries.txt`](boundaries.txt) doesn't allow.

## Documentation

| To | Read |
|----|------|
| Look up the `Praxis` kind and its commands | [Praxes](https://github.com/craigparra/chthonios-context-agents/blob/main/docs/praxis.md) |
| Look up the fields of a route | [Named tasks](https://github.com/craigparra/chthonios-context-agents-server/blob/main/docs/named-tasks.md) |
| Publish and release personas and skills | [The kit](https://github.com/craigparra/chthonios-context-agents/blob/main/docs/kit.md) |
| Understand the check of a corpus | [The corpus praxis](corpus/README.md) |
| Follow this repository's rules | [Agent guide](AGENTS.md) |

## License

[MIT](LICENSE)

# hoja-de-ruta — your plan's roadmap above the prompt

[Castellano](README.md) · **English**

## The problem

You keep plans for your agent in Markdown files: a goal, a handful of phases, notes
that grow every session. After three sessions nobody knows which plan the current
session is working on, which phases are done and which one is waiting for you to
review. You open the file, scroll past two hundred lines of notes, and guess.

## The solution

`hoja-de-ruta` ("roadmap" in Spanish) is a **mod for Claude Code**: a plugin made of
function hooks that changes Claude Code's own interface. It finds the plan the session
is working on and shows it in two places:

- **A band above the prompt:** `◎ Checkout redesign · ✓ 1/4 · ◐ 1 · ⚑ 1 a revisar`
  and a `Ver plan` button. With no plan yet: `◎ Sin plan vinculado [Elegir plan]`.
- **A side pane:** the goal, every phase with its state, the one you are on (`▶`),
  and buttons to re-read the plan, switch plans, or ask Claude to bring the roadmap
  up to date (the button fills the prompt; you decide whether to send it).

Nobody has to tell it which plan: it links the plan Claude reads or edits, and inside a
git worktree it deduces the plan of that branch. `/hoja-de-ruta <name>` picks one by hand.

The interface text is in Spanish (`hecho`, `en curso`, `a revisar`, `pendiente`).
The plan format accepts Spanish or English headings.

## The plan format

A plan is any `.md` file in your plans folder (`plans/` at the project root by default).
The mod reads one section:

```markdown
# Checkout redesign

## Roadmap

**Goal:** Pay in two steps.

- [x] Measure drop-offs
- [~] New payment form
- [?] Copy for the error messages
- [ ] Test with five customers

## Notes

Everything else in the file is yours; the mod ignores it.
```

| Marker | Meaning | Shown as |
|---|---|---|
| `[x]` | done | `✓` |
| `[~]` | in progress | `◐` |
| `[?]` | done, waiting for **you** to review it | `⚑ a revisar` |
| `[ ]` | pending | `○` |

Rules, exactly as the parser applies them:

- The section is `## Hoja de ruta` or `## Roadmap` (level 2). It ends at the next
  `#` or `##` heading.
- The goal is the `**Goal:**` or `**Objetivo:**` line. Without one, the mod uses the
  first lines under a `## Objetivo` heading, or the `description` in the front matter.
- Phases are the top-level checkboxes (`- [x] …` or `* [x] …`); indented ones are
  ignored. Text after ` — ` is treated as a note and left out of the phase name.
- Phase names and the goal are cut to their first clause and **7 words at most**, so
  they read at a glance. Keep them short.
- The title is the first `# ` heading, else `name:` in the front matter, else the file name.
- Code blocks are skipped. `README.md`, `INDEX.md`, `INDICE.md` and anything under
  `_archive/` or `_archivo/` is never taken as a plan.
- A file in a subfolder, `plans/checkout/research.md`, belongs to `plans/checkout.md`
  when that file exists.

A plan **without** that section still shows up: the pane lists its checkboxes grouped
by heading (or, with no checkboxes, the numbered lists under headings that mention
*phases*, *steps*, *next*, *pending*, *plan* or their Spanish words), warns that the phases were deduced, and offers a button that
asks Claude to write the section.

## How it works

The plan is linked to the session by whichever comes first in this order of strength:
**picked by hand > edited > read > deduced from the worktree**. A read never replaces
an edited plan, and only another hand pick or a resume prompt that names a plan (below)
replaces a hand-picked one.

- **Claude reads or edits a plan** (Read, Edit or Write on a file in the plans folder
  of this project or of one of its worktrees). A Bash command that names exactly one
  plan file counts too (`cat`, `sed -i`, `python`…); one that names several (a `grep`,
  an `ls`) does not. Only the main session counts, not subagents.
- **Inside a worktree** at `<project>/.claude/worktrees/<slug>` (where Claude Code puts
  them): the plan named like the branch or the slug; else the last plan the branch
  touched (uncommitted changes first, then commits since it left `main` or `master`);
  else the plan whose name looks most like the branch; else the most recent one.
- **A prompt that starts with** *retoma*, *sigue*, *continúa* or *reanuda* (Spanish for
  resume/continue) links the plan it names.
- **`/hoja-de-ruta <name>`**, or the `Elegir plan` button, picks it by hand. The picker
  lists the plans of the project and of all its worktrees, newest first.

It re-reads the plan at the end of every turn, so edits made by you or by another agent
show up on their own. The link is remembered per session (the last 100 sessions, in the
mod's own Claude Code storage), so resuming a session brings its plan back.

The "project" is the git repository the session runs in (its main checkout, when the
session is inside one of its worktrees). Outside a git repository any folder with the
plans folder's name counts.

What it touches: it reads plan files and runs read-only `git` commands (`rev-parse`,
`status`, `merge-base`, `log`). It writes nothing to disk unless you turn on
`writeLinkFile` (see Options).

## Install

You need Claude Code with mod (function-hook plugin) support; it was tested on Claude
Code 2.1.331. `git` is optional (only for the worktree features).

At the prompt of a Claude Code terminal session:

```text
/plugin install hoja-de-ruta --marketplace AdriaMG98/hoja-de-ruta
```

Answer `y` to add the marketplace, then pick a scope (user is the first one). If it says
`2 userConfig options not yet set`, that is fine: the defaults apply. From a shell:

```bash
claude plugin install hoja-de-ruta --marketplace AdriaMG98/hoja-de-ruta
```

In the desktop app, where `/plugin` does not run: click **+** next to the prompt box,
then **Plugins**, **Add marketplace** with `AdriaMG98/hoja-de-ruta`, then **Add plugin**.

To try it without installing, from a clone: `claude --plugin-dir /path/to/hoja-de-ruta`.

## Options

Set them with `/plugin configure hoja-de-ruta@hoja-de-ruta`, or at install time with
`--config key=value`.

| Option | Default | What for |
|---|---|---|
| `plansDir` | `plans` | Your plans folder, relative to the project root (`docs/plans`, `planning`…). Absolute paths and `..` fall back to the default. |
| `writeLinkFile` | `false` | Also write `~/.claude/state/plan-<session_id>.json` = `{"plan","ruta","ts"}` with the linked plan, so your own hooks and scripts can know it. When on, files of that name older than 30 days in that folder are deleted. |

## Usage with other agents

The mod itself runs only in Claude Code. The roadmap is plain Markdown, so any agent
(Codex, OpenCode, Gemini CLI, Aider…) can keep it up to date and you see it the next time
you open the repo in Claude Code. Paste this into the agent's instructions file
(`AGENTS.md`, `CLAUDE.md`…):

```markdown
Plans live in `plans/<name>.md`. Every plan starts, right after its title, with a
`## Roadmap` section: a `**Goal:**` line (7 words at most) and its phases as
top-level checkboxes of 7 words at most: [x] done, [~] in progress,
[?] done but waiting for my review, [ ] pending. When you finish or start a
phase, update its marker in the same change. Never mark [x] what I still have
to review: use [?].
```

## Demo

Real output of [`demo/demo.sh`](demo/demo.sh), which builds a toy project with one plan
in a temporary folder (the demo prints its path) and runs the mod's command in headless Claude Code sessions
(`claude -p`; a slash command answered by the mod calls no model and needs no login). It
was run with an empty `HOME`, so no other plugin or setting was loaded. The band and the
pane only draw in an interactive session.

```text
$ head -10 plans/checkout.md
# Checkout redesign

## Roadmap

**Goal:** Pay in two steps.

- [x] Measure drop-offs
- [~] New payment form
- [?] Copy for the error messages
- [ ] Test with five customers

$ claude -p --plugin-dir <repo> "/hoja-de-ruta"
hoja-de-ruta: Hoja de ruta abierta; esta sesión aún no tiene plan.

$ claude -p --plugin-dir <repo> "/hoja-de-ruta checkout"
hoja-de-ruta: Hoja de ruta: Checkout redesign

$ claude -p --plugin-dir <repo> "/hoja-de-ruta billing"
hoja-de-ruta: No hay ningún plan que se llame «billing» en plans/.

Demo left in: /tmp/hoja-de-ruta-demo.XXXXXX
```

(*"Roadmap open; this session has no plan yet"*, then the plan's title, then *"there is
no plan called «billing» in plans/"*.)

## Tests

```bash
claude plugin test .       # 17 tests: parser, linking rules, options, command
claude plugin validate .   # manifest, hooks module and types
```

Requires a recent Claude Code: tested with 2.1.333; in 2.1.263 the `plugin test` command does not exist. Check with `claude --version`.

## Verify the install

In a temporary folder, without touching any real project:

```bash
T=$(mktemp -d) && cd "$T" && git init -q
mkdir plans
printf '# Test plan\n\n## Roadmap\n\n- [x] One\n- [ ] Two\n' > plans/test.md
claude -p "/hoja-de-ruta test" < /dev/null
# hoja-de-ruta: Hoja de ruta: Test plan
claude -p "/hoja-de-ruta nope" < /dev/null
# hoja-de-ruta: No hay ningún plan que se llame «nope» en plans/.
```

If you get a model's answer or `Not logged in` instead, the mod did not load: check
`claude plugin list`. Then open `claude` in that folder, type `/hoja-de-ruta test` and
the band shows `◎ Test plan · ✓ 1/2`. Delete the folder with `rm -rf "$T"`.

Rather have your agent install it? A step-by-step guide for Claude Code, Codex and other agents is coming soon at [adriamartinez.es](https://adriamartinez.es).

## Uninstall

```bash
claude plugin uninstall hoja-de-ruta@hoja-de-ruta
claude plugin marketplace remove hoja-de-ruta
```

With `writeLinkFile` on, also delete `~/.claude/state/plan-*.json`.

## License

MIT. See [LICENSE](LICENSE). Made by Adrià Martínez.

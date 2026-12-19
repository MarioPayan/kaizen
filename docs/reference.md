# Commands and configuration

Kaizen traps concrete problems found while a skill runs and collects them for an
agent to repair later in one focused session. It is deliberately not a workflow
engine: there is no server, runner, approval pipeline, or UI.

Each finding is a Markdown file at
`<feedback>/<skill>/<YYYY-MM-DD>-<slug>.md`, written as
[skill-reflect.md](../skills/_lib/skill-reflect.md) describes. Its stable id is
`<target>/<skill>/<filename>`. A sibling `.patch` may contain an old proposal;
agents may reuse it only when it still applies.

Statuses are exactly `open`, `fixed`, and `dropped`. A missing or unknown status
is treated as `open`.

## Commands

```text
kaizen status [--bar]
kaizen list [--by scope|skill] [--target <name>] [--missing-from <file|->] [--json|--text]
kaizen show (--scope <key> | --skill <name>) [--target <name>] [--json]
kaizen capture --check --skill <name> --scope <path> --slug <slug>
kaizen capture --write --skill <name> --scope <path> --slug <slug>
  --severity low|medium|high --outcome complete|partial|errored
  [--context-file <file|->] [--target <name>] [--date YYYY-MM-DD] [--new]
kaizen close <id>... (--fixed <sha> | --dropped "reason")
kaizen close --json <file|->
kaizen doctor
kaizen aliases [--json|--text]
kaizen mine [--days N] [--limit N] [--json|--text]
kaizen prune [--days N] [--dry-run]
kaizen migrate [--dry-run]
kaizen link [--target <name>] [--force]
```

`status` prints only the open count (`kaizen: 38 open`; `--bar` prints
`改 ○38` for a statusline). It prints nothing until a config exists, and
nothing without `--bar` when `cadence.sessionHook` is `false`. The plugin's
`SessionStart` hook runs it with a 5-second timeout (where `timeout` exists)
and always exits 0.
Over a synthetic backlog of 500 open items it took a median of 80 ms in 15 runs
(Node 24, Linux), against about 40 ms for a bare `node -e ''`.

`list` emits JSON by default for agents. `--text` is the human view. `close` is
all-or-nothing for validation: if any id or disposition is invalid, no item is
changed. JSON close input is an array of objects such as
`[{"id":"user/demo/2026-01-01-example.md","fixed":"abc123"}]`; use a
`dropped` string instead to record a reason.

`list --missing-from <file|->` checks that a review covers the backlog: it
prints the listed ids whose text does not appear in the given file (a review
page's HTML, or a list of ids) and exits 1 while any is missing.

`list` returns open items plus fixed items that **recurred after their fix**,
which carry a `recurredAfterFix` object (`fixedOn`, `source`, `dates`); `close`
accepts those again. The fix date is the first of `closed_at`, the leading
date of `verified_at`, or the committer date of `applied_sha` (else a
sha-shaped `fixed_by`) in the target's repository. A recurrence counts when the
date on its `## Recurrence` heading is strictly later; undated recurrences and
items with no resolvable fix date are never flagged.

`list --text` is the index `/kaizen` starts from. `show --scope <key>` (a key
as `list --by scope --text` prints it; `--skill` for a skill group) prints one
group's items in that order, each as its whole file under a
`==> <id> [severity] <==` line, Recurrence sections included; `--json` gives
the `list` item fields plus `text`. An unknown key exits 1.

`capture --check` looks across every skill and target, and names the first
missing flag in its `reason`. Rules, first hit wins:
same skill and normalized scope; same skill and three shared slug words; any
skill with the same resolved scope file and three shared content words (slug
plus `# ` title, stopwords dropped); any skill with three shared content words
covering 60% of the shorter set. `match` only names open items. When nothing
open matches, a fixed lookalike is returned as `fixedMatch`: the capture appends
its `## Recurrence` there, which is what `doctor` and `list` resurface.

`capture --write` does the check and the write in one call. The body (from
`--context-file`, else stdin) needs non-empty `## Context`, `## Suggestion` and
`## Evidence` sections and no frontmatter; `--slug` must be lowercase
dash-separated words, and every invalid input exits 1 naming the problem. On a
`match` or `fixedMatch` it appends the body, headings nested to `###`, under
`## Recurrence — <date>` and prints `Reflection: appended to <path>`.
Otherwise it writes `<feedback>/<skill>/<date>-<slug>.md` (a `-2` suffix rather
than overwrite) with the frontmatter `skill`, `date`, `outcome`, `severity`,
`scope`, `status: open`, and prints `Reflection: <path>`. The feedback dir is
`--target`'s, else that of the first target whose skills or feedback dir has
the skill's folder, else the first target's. `--date` defaults to today
(local); `--new` skips the duplicate check, for a match `capture --check`
showed to be a different failure.

`doctor` checks budgets, target roots, orphan feedback folders, incomplete
open items, missing scope files, and also:

- `scope-stale-checkout` (instead of `scope-file-missing`): the scope is absent
  from the checkout but exists on a remote's default branch
  (`refs/remotes/<remote>/HEAD`), so the item is live and the checkout is
  behind or on another branch;
- `recurred-after-fix`: the rule above;
- `memory-path-missing`: a project memory (`<projects>/*/memory/*.md`) names a
  file that does not exist. Relative paths resolve against the project's own
  context (its dir, its working directory and repository, the target
  repository holding it, whose git history also counts, and feedback dirs);
  a path no base knows is skipped;
- `retirement-candidate` flags a rule in a budgeted file when none of its
  origins match a suggestion in the last 60 days. A match uses the origin
  slug or a scope resolving to the rule file plus two shared words.
  Put `<!-- origin: <slug> -->` on the bullet line, at the end of a paragraph
  under a heading, or on lines directly below that paragraph. Repeat the
  comment or separate multiple origins with commas. A human decides whether
  to retire the rule; kaizen never removes rules.

`aliases` proposes `scopeAliases` for scopes that point at missing files: from
the git rename history of the target's repository (followed to the newest
name), else for a `_lib/` path the one tracked file with the same basename
under `lib/` or `rules/`. It prints the config block and the unresolved scopes;
it changes nothing.

`mine` is a read-only report of capture candidates; it never files anything.
It reads `/insights` facets and session transcripts (sidechains skipped) and
reports capture recall (friction sessions whose transcript wrote into a
feedback dir), hook blocks per guard and trap ("Blocked by <guard> …" followed
by `- <trap>` lines), human messages that open like a correction in English or
Spanish, and per-skill runs (Skill tool calls and slash commands, timed to the
next human message, with the output tokens in between). Transcript formats are
not a stable API: missing fields are tolerated and `parse` counts unparsed
lines, untimed entries, unreadable files and unparsed facets.

`prune` deletes closed items (and their `.patch`) older than `--days`
(default 30). `migrate` converts the old lifecycle fields once. Always preview
a real corpus with `--dry-run` first.

`link` wires capture into your own skills: it symlinks `~/.local/bin/kaizen` to
the CLI (from a plugin install, the marketplace clone under
`~/.claude/plugins/marketplaces/`, which survives updates, rather than the
versioned cache copy) and writes `_lib/skill-reflect.md` into the skills dir of
`--target`, else the first configured target, else `~/.claude/skills`, with
`node "${CLAUDE_PLUGIN_ROOT}/scripts/cli.mjs"` replaced by `kaizen`. It creates
that target's feedback dir and warns when `~/.local/bin` is not on `PATH`. Each
line it prints is `ok` (already in place), `linked`, `wrote`, `created`,
`replaced` (only with `--force`) or `kept`: a different link or file is left
untouched, named, and makes it exit 1. The plugin runs it as `/kaizen:link`.

## Configuration

Create `~/.claude/kaizen/config.json` (or set `KAIZEN_CONFIG`). Only `version`
and `targets` are required; the rest shows the defaults, except `budgets`,
which is empty by default:

```json
{
  "version": 1,
  "targets": [
    {
      "name": "user",
      "skills": "~/.claude/skills",
      "feedback": "~/.claude/skills-feedback"
    }
  ],
  "scan": { "enabled": false, "roots": [], "depth": 3 },
  "cadence": { "sessionHook": true },
  "budgets": [{ "path": "~/.claude/CLAUDE.md", "maxBytes": 12000 }],
  "sources": { "projects": "~/.claude/projects", "facets": "~/.claude/usage-data/facets" }
}
```

Targets name the skills tree and its feedback directory. A target may add
`scopeAliases`, a map from old scope paths to new ones (a key ending in `/`
maps a directory prefix; the longest key wins); it applies wherever a scope is
resolved: `list` grouping, `doctor`, capture dedupe and retirement matching.
Optional scan roots only discover project `.claude/skills` directories. Budgets
let `doctor` flag always-loaded files that have grown past their byte ceiling;
a budget path may be a single file (symlinks are followed) or a directory
(every file under it). `sources` (both optional, defaults shown) is where
`doctor` reads project memories and `mine` reads transcripts and facets.

Categories (the `skill` field) stay in the data and show in `list` and in the
`/kaizen` review.

---
id: '0037'
title: "The reviewer ships as a plugin agent that carries no rules, only where the repo's rules are"
type: architecture
status: proposed
date: 2026-12-18
supersedes: []
superseded_by: []
---

# ADR-0037: The reviewer is a plugin agent that reads the repo's law instead of restating it

## Context

ADR-0017 gave the coverage layer a mechanism: a fresh reader, blind to the author's intent and
aware of the repo's law, whose findings must state a concrete failure and are reproduced
before anyone acts on them. The mechanism has one home, a brief written inline in the vendored
`/wrap-up`, and one trigger, the author finishing a task. Nothing in the method reviews a merge
request, which is where a team's second reader actually works.

Teams using the method built that reviewer themselves, and the evidence of what works comes
from them.

**What a working reviewer did, measured on bida-ia:!224** (slice 0862, the SME calendar screen,
2026-12-16 to 2026-12-17). Two teammates ran the same reviewer prompt and opened every thread on
the merge request:

- **It reviewed a named commit and said so.** Every pass opened with the sha it judged
  (`f8f8f9e2`, then `2330548c`, then `5106af87`) and named a commit that arrived mid-review as
  out of scope rather than half-reading it. It posted a "do not merge until we post the result"
  note before starting.
- **Each finding carried a failure, not an opinion.** Of the first pass's 20 points, the
  blocking ones each named the input and the wrong output: a cancellation refused inside the
  48-hour window keeps the seat and shows a generic message, because the 409's code is dropped;
  a second click between the POST and the re-read books twice and ends with the seat held and an
  error shown, reproduced "with a temporary spec: 2 POSTs, `isBooked = true` and
  `actionError = 'book'`".
- **It proved test gaps by mutation.** "Removing `if (isCurrent())` before `loading.value =
  false` (`:101`) or `failed.value = true` (`:98`), the suite stays green": three guards and
  three surviving mutants, each named with the line and the change.
- **It verified the author's claims instead of accepting them.** The follow-up on `2330548c`
  confirmed 14 of 20 points with one mutation per new guard, and found 5 still open. It also
  found `bun run lint --max-warnings 0` failing on that sha, where the author's reply said lint
  was clean. The third pass re-ran every mutation, saw each one now kill a test, and closed the
  threads.
- **It argued from the repo's records.** Findings cited `CLAUDE.md` §1 for live documents left
  stale, §4 row 63 for the translated-content sweep, the slice's Definition of Done line, and
  `LEDGER.md` lines the change made false. When a slice amendment was wrong it asked for a
  correction line below it, "not rewriting it", because the body is immutable.
- **It never edited code, never approved, and closed only its own threads.**

**The prompt that did this is not in the repository.** bida-ia's committed reviewer,
`.claude/agents/code-reviewer-agent.md` with `.claude/skills/reviewer/SKILL.md`, produces a
single templated note ("Revisión de Código - Inicial", a checklist, an "ID: [UUID]" footer) and
runs on `model: haiku` with `memory: project`. None of !224's threads has that shape; each
carries a `<!-- rv -->` marker that appears nowhere in the repo. The reviewer that worked lives
on teammates' machines. It is invisible to a reader of the repo, unversioned and unreviewable,
which is ADR-0005's failure applied to the most valuable prompt the team has.

**The committed prompts restate the law, and the copies drift.** symfony-base-project's four
`.opencode/prompts/` and their Claude Code port (five agents, nine skills, about 2,300 lines)
state the same Symfony conventions in the navigator, the driver, the pair-programmer, the
reviewer and `docs/code/CONVENTIONS.md`, with nothing holding them equal. ADR-0024 settled that
a standard is cited, not copied; a prompt that copies it is a sixth copy.

**How Claude Code loads plugin agents, measured 2026-12-18** (client 2.1.352,
`claude -p --plugin-dir`, a scratch repo):

- A plugin's `agents/reviewer.md` is offered as `probe:reviewer`: namespaced by the plugin, as
  ADR-0032 measured for plugin commands. It ran and answered as its definition said.
- A repo's own `.claude/agents/reviewer.md` loads beside it as `reviewer`. Neither shadows the
  other.

## Decision

**1. The reviewer carries no rules, only where the rules are.** Its definition tells it what
to read and in what order, never what the repo requires:

- the diff of the change, and the commit or merge request it belongs to;
- `CLAUDE.md`, including its §4 invariants table, and `docs/quality-bar.md`;
- `adr/INDEX.md`, then each in-force decision whose `governs:` matches a changed file
  (ADR-0030), then any decision a changed file or the change's slice cites;
- the slice the change implements, if any, for its Definition of Done;
- `LEDGER.md`, so a known gap is cited rather than reported as new.

A repo's conventions reach it through those files, so a convention changes in one place and
every review sees it. A rule written into the agent would be a copy, and the copy would be
wrong in every repo but the one it was written for.

**2. It holds ADR-0017's contract, and the behaviour !224 showed.** Each finding states a
concrete failure: an input or state and the wrong output, crash or counted cost. A claimed test
gap is shown by a named mutation that survives. A pass names the commit it judged. It does not
edit code, approve, or resolve a thread it did not open. It reads its own files and starts no
subagents, the sentence ADR-0017 requires in every brief.

**3. It returns findings, and posts them only when asked.** By default it returns a structured
list to the session that started it, which is how `/wrap-up` uses it. Asked to review a merge
request, it posts through the host's CLI (`gh` or `glab`), one thread per finding anchored to
its line, minor points gathered into one note, in the language the repo's `CLAUDE.md` sets for
review replies. A follow-up pass re-checks each open point on the new commit, by mutation where
the point was a test gap, and closes only threads it opened. The marker that lets a follow-up
find its own threads is part of the definition, not of anyone's memory.

**4. It ships in its own plugin in stele's marketplace, not in the hooks plugin.** A team can
take the reviewer without the lifecycle hooks, which bida-ia has deferred as a team decision
(bida-ia `LEDGER.md`, "the three Claude Code hooks stele 0.7.0 vendored"). Both plugins carry
the package version, held equal by the test that holds the hooks plugin's (ADR-0032).

**5. A repo adapts it by writing its own agent, which loads beside it.** The measurement shows
there is no shadowing to rely on, so "adapted locally, kept on update" (ADR-0023) has no meaning
here. A repo that needs more than its records can say writes `.claude/agents/<name>.md`, and
both are offered. If a rule is worth adding to a review, it is worth adding to the repo's
records, where the plugin's reviewer already reads it.

**6. `/wrap-up` uses it, and stops carrying the brief.** Step 3 keeps what belongs to the
author's session: when the pass runs, the intake rules (reproduce before acting, route what
survives, record rejections at the site). What the reviewer reads and how it reports moves to
the agent, so the brief has one home. With the plugin absent, `/wrap-up` says the pass needs it
and reports the pass as skipped, never as run.

**7. The model is `sonnet`, never `haiku`.** Review is judgement, which `docs/quality-bar.md`
assigns to Sonnet. The agent keeps no `memory:`: what a review learns about a repo goes in that
repo's records, where its teammates' reviewer reads it too.

**Rejected, so the next fresh reader need not re-raise them (ADR-0012):**

- **Shipping symfony-base-project's prompts as they are.** Most of their text is one stack's
  conventions (the Mother pattern, `markAsUpdated()`, DBAL repositories, `make phpstan`), wrong
  in every other repo, and copied five times within the one repo.
- **A planner, driver and pair-programmer alongside it.** The driver is the main session, which
  already implements under the hooks. The pair-programmer starts agents that start agents, the
  unbounded fan-out ADR-0017 records costing a month's budget. The planner is worth building and
  is deferred to `LEDGER.md` until the reviewer has proven the shape.
- **Vendoring the agent through `/init-method`.** It would make the agent adaptable in place,
  and nothing in it is meant to be adapted: a repo's difference belongs in its records. Vendoring
  would add a copy per repo for `--check` to reconcile, and bida-ia's adapted `/audit` and
  `/wrap-up` show where adapted copies go.
- **Putting it in the hooks plugin.** Decision 4.

## Consequences

- ADR-0032 decision 3 kept commands out of the plugin because a skill calling a vendored script
  updates through two channels. The reviewer calls no vendored script; its contract with a repo
  is the method's file layout (`CLAUDE.md`, `adr/INDEX.md`, `governs:`, `LEDGER.md`), which
  changes only in a release that changes the layout. A release that does must update the agent
  in the same change.
- `--check` cannot see the reviewer, as it cannot see the hooks plugin. A stale reviewer is one
  whose plugin version trails the repo's install, and `claude plugin update` is the remedy.
- Changing `/wrap-up` changes a vendored command, so the build ships in a minor release.
- The reviewer is reached as `stele-review:reviewer` (or whatever the plugin is named), not as a
  bare name. Measured for agents as for commands.
- Not measured: whether a plugin agent loads in the VS Code extension, and whether a project-
  scope install of a second plugin from the same marketplace rewrites `.claude/settings.json`
  as ADR-0032 measured for the first. The build verifies both before claiming them.
- The `<!-- rv -->` prompt on bida-ia teammates' machines is the reference implementation and
  has not been read. The build starts from it, generalised by decision 1, and this record is
  amended if it contradicts anything above.
- No `governs:` yet: the plugin's files do not exist, and a glob matching nothing fails
  `check-governs`. The build adds the list.

# A DHIS2-Native AI Agent — Strategic Architecture

Target: an on-edge (Ollama-powered) agent that genuinely understands DHIS2 —
its org-unit hierarchy, data elements, category combinations, programs, and
analytics — and *acts* with precision. Full read + write, served to many
concurrent users. This document is the design north star, not the current code.

Decisions locked with the team:
- **Action scope:** full agent (read **and** write), with the riskiest tasks
  run in a guided/confirmed mode. Start with the full-agent shape.
- **Deployment:** shared, GPU-backed server, many concurrent users, delivered
  inside DHIS2 as an app.

---

## 1. Why AI Insights is a dead end for this goal

The forked app is a **one-shot prompt-stuffing** design: pick data → dump a
sample into one prompt → the model narrates. It has no concept of DHIS2. It
cannot decide *what* to fetch, cannot chain steps ("find the district, then
compare its last 3 months to the national average"), cannot act, and its single
"intelligence" is keyword matching. We proved this live — every answer fell back
to keyword guessing.

A state-of-the-art tool does the opposite: the model **plans and calls typed
DHIS2 tools in a loop**, grounded in the instance's real metadata, and verifies
itself before acting. The intelligence is in the *orchestration*, not in a big
prompt.

This is the paradigm shift:

```
AI Insights (prompt-stuffing)        DHIS2 Agent (tool-calling loop)
------------------------------       --------------------------------
user picks data                      user asks in plain language
  ↓                                    ↓
stuff rows into 1 prompt              model plans: which tools, what order
  ↓                                    ↓  ↑ (loop, up to N steps)
model writes prose                   call DHIS2 tools → observe → refine
                                       ↓
                                     verify → (confirm if writing) → act → explain
```

---

## 2. Architecture overview

Five layers. Each is independently testable and swappable.

```
┌──────────────────────────────────────────────────────────────────┐
│  DHIS2 App UI (React)  — chat + confirmation + charts + audit view │
└───────────────┬──────────────────────────────────────────────────┘
                │ user's DHIS2 session (cookie)  — every call is "as the user"
                ▼
┌──────────────────────────────────────────────────────────────────┐
│  Agent Orchestrator (backend service)                              │
│   • ReAct-style plan/act/observe loop                              │
│   • tool router + argument validation                              │
│   • permission gate + write-confirmation gate + audit log          │
└───┬───────────────────────────┬──────────────────────┬────────────┘
    │                           │                      │
    ▼                           ▼                      ▼
┌────────────┐        ┌───────────────────┐   ┌──────────────────────┐
│ Grounding  │        │  DHIS2 Tool Layer │   │  LLM Serving (edge)  │
│  layer     │        │  (typed functions │   │  Ollama / vLLM       │
│ metadata + │◄──────►│  over DHIS2 API)  │   │  tool-calling model  │
│ vector idx │        └─────────┬─────────┘   └──────────────────────┘
└────────────┘                  │
                                ▼
                        ┌───────────────┐
                        │   DHIS2 core  │  (Web API — analytics, metadata,
                        │  + Postgres   │   tracker, data value sets)
                        └───────────────┘
```

The agent **never talks to Postgres directly**. It only calls the DHIS2 Web API,
as the logged-in user, so DHIS2's authentication, sharing, org-unit scoping, and
authority checks are enforced for free — including for writes. This is the single
most important safety and correctness decision.

---

## 3. The grounding layer — how it actually *understands* DHIS2

An LLM has never seen your instance. "Understanding DHIS2" = giving the model a
faithful, queryable model of *this* instance's metadata and structure. Three
parts:

### 3a. Metadata knowledge base
On startup (and on a refresh schedule), harvest and index:
- **Data elements** (+ value type, aggregation type, category combos, which
  data sets and groups they belong to)
- **Indicators & program indicators** (+ their numerator/denominator meaning)
- **Category options / combos** (so "girls under 1" resolves to the right
  disaggregation, not just the data element)
- **Org unit hierarchy** (full tree with levels, groups, paths, geometry)
- **Programs, stages, tracked-entity attributes** (for tracker questions)
- **Data sets** and their period types (so the agent knows BCG is monthly, not
  weekly, and won't ask for an impossible period)

### 3b. Semantic + lexical retrieval
Embed every metadata item's name, description, and synonyms into a vector index
(pgvector or a local store), backed by the lexical matcher we already built.
Hybrid retrieval (embeddings + keyword + synonyms) turns "kids who got their
measles shot" into a ranked shortlist of real UIDs. The model chooses from the
shortlist by index — **it can never emit a UID that doesn't exist.** That single
constraint eliminates the largest class of failures.

### 3c. Structural rules the model is told, not left to guess
A compact "DHIS2 operating manual" in the system prompt: how periods work
(relative keywords, week/month/quarter/year), that analytics reflects the last
analytics run (freshness), that org-unit scoping is hierarchical, that writes go
through dataValueSets / tracker endpoints, etc. Rules, not data — small and
stable.

---

## 4. The tool catalog

Tools are typed functions with JSON schemas. The model calls them; the
orchestrator validates arguments against the grounding layer before executing.

### Read / navigate tools (Phase 1)
| Tool | Purpose |
|---|---|
| `search_metadata(query, type)` | hybrid retrieval → candidate UIDs w/ context |
| `resolve_org_unit(name, parentHint)` | disambiguate "Bo" → correct org unit UID |
| `get_org_unit_children(uid)` | walk the hierarchy for breakdowns |
| `run_analytics(dx[], pe, ou[], filters)` | the core aggregate query |
| `run_event_analytics(program, ...)` | tracker/event aggregate query |
| `describe_data_element(uid)` | value type, disaggregations, data set, period type |
| `check_data_freshness()` | last analytics run time → attach to every answer |
| `make_chart(series, type)` | render a visual alongside the narrative |

### Write / act tools (Phase 3, confirmation-gated)
| Tool | Purpose | Guardrail |
|---|---|---|
| `preview_data_value(...)` | dry-run: show exactly what would be written | always first |
| `write_data_value_set(...)` | data entry | requires explicit user confirm + authority |
| `create_indicator(...)` | metadata authoring | confirm + preview + authority |
| `bulk_import(payload)` | large changes | "hardcore" → **guided mode** only |

"Hardcore" tasks (bulk metadata import, org-unit restructuring, deletions) run in
**guided mode**: the agent prepares the payload and walks the user through
executing it themselves, rather than committing autonomously. This matches the
team's "some hardcore tasks guided" decision and keeps blast radius small.

---

## 5. Precision — the mechanisms that make it trustworthy

Precision is not "a better prompt." It's a stack of guarantees:

1. **Grounded selection.** Model picks metadata by index from a retrieved
   shortlist → no hallucinated UIDs, ever.
2. **Constrained decoding.** Tool calls / JSON emitted under a schema
   (Ollama tool-calling + `format`), so arguments are always well-formed.
3. **Argument validation.** The orchestrator re-checks every argument against
   the grounding layer (does this UID exist? is this period valid for this data
   set?) before any API call. A bad arg is rejected and the model retries.
4. **Confirmation card for reads that matter, mandatory for all writes.**
   "Reading BCG doses, week 29 2026, Bo — confirm." The demo moment *and* the
   safety valve.
5. **Self-verification pass.** After fetching, a second model turn checks the
   answer against the returned numbers ("does the narrative match the data?")
   before showing it — catches narration drift.
6. **Freshness labelling.** Every answer carries "data as of <last analytics
   run>", so a stale number is never presented as live.
7. **Audit log.** Every tool call (read and write) is logged with user, args,
   result, timestamp — non-negotiable for a write-capable agent in a MoH.

---

## 6. On-edge model choice (grounded in current benchmarks)

The whole thing hinges on a local model that does **reliable tool calling**.
Current landscape (mid-2026):

- **Development / prototype:** Qwen3 7–8B or Llama 3.1 8B — run on a single
  small GPU, solid structured-JSON tool calls. Qwen3 currently has the lowest
  "dropped tool call" rate among small local models.
- **Production (shared server):** Qwen3 32B / Gemma 4 27B (≈24 GB VRAM) for a
  strong general agent, or Llama 3.3 70B (48 GB+ VRAM) for the highest
  well-formed-call ceiling (~97%). GLM-4.7 32B is worth testing for long-context
  agent tasks (128K context helps when the metadata shortlist is large).
- **Serving for concurrency:** Ollama is fine for the prototype, but for many
  concurrent users move to **vLLM** — continuous batching gives multiples of the
  throughput on the same GPU. Put a request queue in front so bursts wait rather
  than error. Keep the app tier stateless; per-user DHIS2 auth lives in the
  request, not the model.

Do not marry one model. Keep the model behind the orchestrator's interface and
**benchmark candidates on our own DHIS2 task set** (Section 8) — public
leaderboards don't measure DHIS2 tool use.

---

## 7. Multi-user & security shape

- **Identity:** the agent acts *as the user*. The backend forwards the user's
  DHIS2 session/token on every API call. No service account with god rights.
- **Isolation:** stateless orchestrator; conversation state keyed per user;
  model server shared but never sees credentials.
- **Data residency:** model runs on-prem/edge → no health data leaves the
  network. This is the core reason for on-edge over a cloud API, and the point
  to make loudest to leadership.
- **Write safety:** authority check (DHIS2 says user *can* write here) + explicit
  confirmation + dry-run preview + audit entry. All four, every write.
- **Rate & cost:** a queue + per-user concurrency cap protects the GPU.

---

## 8. Roadmap (builds on the 5-week plan, doesn't replace it)

| Phase | Goal | Exit criterion |
|---|---|---|
| **P1 — Grounded read agent** | tool-calling loop with read/navigate tools + grounding layer; charts + confirmation | Answers 30-question eval set with measured accuracy; picks correct UID/period/OU |
| **P2 — Serving & scale** | move model to vLLM; concurrency queue; per-user auth; audit log | N concurrent users at acceptable latency; every call audited |
| **P3 — Write agent (gated)** | preview + confirm + authority-checked writes for data entry & simple metadata | Zero unconfirmed writes; full audit trail; guided mode for hardcore tasks |
| **P4 — Hardening** | self-verification pass, freshness labels, failure/refusal UX, red-team | Agent says "I can't/I'm unsure" correctly; passes adversarial review |

**Evaluation is the backbone, not an afterthought.** Build a DHIS2 task set
(≥30 read questions, then write scenarios) with known-correct answers. Every
model swap and prompt change is scored against it. This is what you show
leadership instead of three cherry-picked demos, and it's what tells you when
the write agent is safe to enable.

---

## 9. Honest risks & open questions

- **Small local models still drop tool calls.** Even the best sub-8B models
  aren't as reliable as frontier cloud models at multi-step agentic tasks. The
  grounding + validation layer is what makes a mid-size local model *usable*;
  budget for the production GPU rather than hoping an 8B model is enough.
- **Write autonomy vs. trust.** A write-capable agent in a health ministry is a
  governance question as much as an engineering one. Starting read-only in the
  demo, with writes visibly gated behind confirmation, is how you earn the
  permission to enable them. "Full agent" as the *architecture*, phased
  enablement as the *rollout*.
- **Metadata drift.** The grounding index must refresh when metadata changes, or
  the agent resolves to stale UIDs. Needs a refresh trigger/schedule.
- **Freshness gap (already hit).** Analytics is not live. The agent must always
  disclose "as of last analytics run" or someone will act on stale numbers.
- **Evaluation cost.** Building and maintaining the task set is real work — but
  it's the difference between "a demo" and "a tool leadership will fund."

---

## 10. What changes in the current codebase to get onto this path

We already built the seeds of the grounding layer (`metadataIndex.js`,
`periods.js`, `queryResolver.js`). The migration is additive, not a rewrite:

1. Promote `metadataIndex` into the full grounding layer (add category combos,
   programs, data sets, org-unit tree; add embeddings alongside the lexical
   matcher).
2. Replace the single `resolveQuery` call with an **orchestrator loop** that
   exposes the Section-4 read tools and uses Ollama tool-calling instead of the
   one-shot JSON prompt.
3. Add the confirmation → chart → self-verify → freshness pipeline in the panel.
4. Stand up the backend service (the orchestrator + audit log) — this is the new
   component, and where writes will eventually live.

---

## Sources
- [Ollama — tool calling](https://docs.ollama.com/capabilities/tool-calling)
- [Ollama blog — tool support](https://ollama.com/blog/tool-support)
- [Best local models for tool calling, 2026 (tested)](https://localaimaster.com/blog/best-ollama-models-tool-calling)
- [Local LLM tool-calling benchmarks, 2026](https://www.promptquorum.com/power-local-llm/best-local-models-tool-calling-2026)
- [Berkeley Function Calling Leaderboard / BFCL v4](https://awesomeagents.ai/leaderboards/function-calling-benchmarks-leaderboard/)
- [DHIS2 Web API — analytics](https://docs.dhis2.org/en/develop/using-the-api/dhis-core-version-master/analytics.html)

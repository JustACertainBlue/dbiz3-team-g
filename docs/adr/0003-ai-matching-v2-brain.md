# ADR 0003 — AI Tour Matching v2: rules read first, free LLMs add meaning, every model output is checked

- Status: Accepted (decided by the AIT owner, 2026-12-16); v2 is the default brain, v1 stays behind `AIT_BRAIN=v1`
- Spec: [`docs/spec/specs/spec-AIT.md`](../spec/specs/spec-AIT.md) US-1, BR-004 – BR-008, BR-011, BR-017; the spec was aligned with this decision on 2026-12-18 (AC-AIT-FAIL, BR-004, BR-017, flows 4.1/4.2, clarifications #38 and #39, which replaces #29)
- Code: `src/lib/ait/v2/*`, `src/lib/ait/brain-flag.ts`, `src/lib/ai/llm-service.ts` (`runJsonCall`, `raceParse`),
  `src/lib/ai/openai-compat-client.ts` (model roles), `src/lib/matching/scoring-engine.ts` (soft ranking)
- Tests: `tests/contract/ai-matching/` (contract suite), `tests/unit/ait-v2-*.test.ts`, `tests/integration/ait-v2-*.test.ts`

## Context

The first AI Matching brain (v1) sent each Agency message to one LLM and trusted its JSON. On real
conversations it answered wrongly in ways the Agency could see: a craft that was refused ("không phải gốm")
was searched for, a village name removed its craft, dates such as "mốt" were read from "một", and a slow or
rate-limited model left the turn without an answer. The project may only use **free** LLM tiers, which are
slow at times (2–15 s), return 503/429, and are retired without notice (Groq `llama-3.3-70b-versatile`, 12/2026).

Requirements that follow from the spec and from that experience:

1. A turn must be answered correctly **even when every model is down** (BR-017: never score from incomplete AI output).
2. A model may add meaning the rules cannot read ("đoàn lớn tuổi, không đứng lâu", "rẻ thôi"), but may never
   invent a value the Agency did not say.
3. The Agency sees cards within ~3 s; text written by a model may arrive after the cards.
4. Behaviour must be measurable: a fixed suite of real conversations, run with a fake model in CI and with the
   real free models on demand.

## Decision

1. **Rules first.** `v2/parse.ts` reads craft, group size, date, budget, pickup, audience, removals and negation
   with a Vietnamese lexicon (`v2/lexicon.ts`, accent-insensitive `v2/normalize.ts`). `v2/merge.ts` folds a turn
   into the conversation state. Most turns never call a model (29 of 184 turns in the suite do).
2. **The model is asked only when the rules are unsure** (`wantsModel` in `v2/soft.ts`): wishes such as
   "nhẹ nhàng", "kể chuyện", "mang về", or a desire word with fewer than two criteria read.
3. **Every model value must quote the message.** `v2/llm-parse.ts` `applyModelValues` keeps a value only when its
   `quote` occurs in the Agency's text and names that value (a village quote cannot remove its craft:
   `namesCraft`). Rule values are never overwritten. Dropped values are counted in the log, never the text.
4. **Two free providers at once for reading.** `runJsonCall(..., 'parse')` asks Groq (`openai/gpt-oss-20b`) and
   Gemini (`gemini-3.5-flash-lite`) in parallel and takes the first usable answer, inside a hard 3 s cap
   (4 s when the rules found the turn unclear). Past the cap the turn goes on with the rule result.
   Real runs on 17/12 showed why: either provider alone timed out on about half of the turns, at different
   turns; asking one after the other left 1/29 (Gemini first) and 14/29 (Groq first) turns without a model read.
   Cloudflare is skipped for reading (its small models invented quotes, its chain took 5–9 s).
5. **A usable model read is cached** for 30 minutes in memory, keyed by a SHA-256 of prompt version, known
   state and message (`AIT_V2_PARSE_CACHE=0` turns it off).
6. **Soft wishes rank, they do not filter** (`softRanking`, `softScore`): wanted kind +3, within the price cap +2,
   avoided kind −3, storytelling / take-home / short +1; the first three cards come from different crafts.
   Price caps follow the Agency's own history (`max_budget_per_person` in the preference profile).
7. **Writing is separate from reading.** Cards and a template intro are returned at once; the natural intro, the
   line after the cards and the reasons are written afterwards (`/api/ait/matching/reasons`), again by Gemini
   (`GEMINI_WRITE_MODEL`, default `gemini-3.5-flash-lite`) and Groq in parallel. `gemini-4-hydrogen` was tried
   first and dropped on 17/12: 0 of 22 writing calls answered (15 time-outs, 6× 503), so the text came from the
   last fallback after ~23 s. `v2/intro.ts` rejects a text that states a number or place not in the facts, uses
   superlatives ("đẹp nhất", "duy nhất"), or asks a second question; the template stays then. A provider whose
   answer is not a JSON object cannot win the race; one refused at once with 503 or 429 is asked once more after
   0.6 s when time is left.
8. **One flag, two brains.** `brainV2Enabled()` is true unless `AIT_BRAIN=v1`; the 17 legacy test files pin v1.

## Consequences

- With every model off, the suite still passes on the code tier (rules only): the model is an improvement,
  never a dependency. A provider outage costs nuance, not correctness.
- Reading uses two requests per model turn (about 15 % of turns), well inside both free tiers.
- Chat text is never logged; `AIT_TRACE=1` (local only) is the one exception for debugging.
- New wishes need a lexicon entry or a prompt change plus a contract case; `build-cases.py` regenerates the suite.

## Evidence (contract suite, `tests/contract/ai-matching/`)

| Tier | Brain | Data | Result | Date |
|---|---|---|---|---|
| Code (fake model) | v2 | snapshot | 127/127 | 2026-12-17 |
| Rules only (every model call fails) | v2 | snapshot | 127/127 | 2026-12-17 |
| Code (fake model) | v2 | seed | 121/127 (6 need catalog rows the seed lacks) | 2026-12-16 |
| Code (fake model) | v1 | snapshot | 11/127 | 2026-12-16 |
| Real free models, Gemini then Groq | v2 | snapshot | 125/125, p50 27 ms, p95 2.1 s, 28/29 model turns read | 2026-12-17 |
| Real free models, Groq then Gemini | v2 | snapshot | 125/125, p50 40 ms, p95 3.0 s, 15/29 model turns read | 2026-12-17 |
| Real free models, Groq and Gemini in parallel | v2 | snapshot | 123/125 and 124/125, p95 0.85–0.9 s, 29/29 model turns read | 2026-12-17 |

How to run: see [`docs/test/ai-matching-contract.md`](../test/ai-matching-contract.md).

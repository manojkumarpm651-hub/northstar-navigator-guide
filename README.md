# Northstar — Post-Diagnosis Care-Navigation Companion

> An AI PM case study — **built end-to-end**, not just specified.
> A greenfield, B2B2C AI product for the U.S. market that helps a recently-diagnosed
> person understand and navigate what comes next — **without ever giving diagnosis or
> treatment advice.**

[![Live demo](https://img.shields.io/badge/Live_demo-Northstar-14524b?style=for-the-badge)](https://northstar-navigator-guide.lovable.app)
&nbsp;
[![Case study PDF](https://img.shields.io/badge/Full_case_study-PDF-8a6414?style=for-the-badge)](./Northstar_Case_Study.pdf)

`Grounded RAG + citations` · `Deterministic safety gate` · `Lighthouse 98 · 96 · 100 · 100` · `Prototype · synthetic data · not medical advice`

---

## TL;DR

In the U.S., a new diagnosis often ends with a label, a leaflet, and a week of anxiety
before anyone helps. **Northstar** is a conversational companion that explains a diagnosis
in plain, sourced language, generates a personalised *"questions for your care team"* list,
and helps navigate next steps — strictly **information and navigation, never diagnosis or
treatment advice.** That single boundary is also the regulatory strategy: it keeps the
product on the non-device side of FDA's line.

What makes it defensible:
- A **deterministic safety gate** intercepts medical emergencies and crisis language *before any AI is called* (escalated in **< 1.4s**, model bypassed).
- Retrieval-grounded answers that **cite their sources**.
- Built to **WCAG 2.1 AA** because the users are anxious, often older, and sometimes impaired — published-app **Lighthouse: Performance 98 · Accessibility 96 · Best Practices 100 · SEO 100**.
- A complete working prototype assembled **solo** on a low-/no-code stack at **~$0 recurring cost**.

| | |
|---|---|
| **Role** | Product Management — strategy, spec, responsible-AI design & full build |
| **Type** | Greenfield AI feature · B2B2C · U.S. healthcare |
| **Stack** | Lovable · Make.com · Supabase · Google Gemini 3.5 Flash |
| **Live demo** | https://northstar-navigator-guide.lovable.app |
| **Full case study** | [Northstar_Case_Study.pdf](./Northstar_Case_Study.pdf) |

---

## Built vs. designed (honest scope)

This is a **real, running prototype on synthetic patient scenarios** — it makes live model
calls and persists to a live database. It is deliberately **not** a production system handling
real PHI. The production path is fully documented, not pretended to exist.

| ✅ Built (working prototype) | 📐 Designed (production path) |
|---|---|
| Conversational companion + "questions for your care team" | Model behind a signed BAA (Claude on AWS Bedrock) |
| Retrieval-grounded answers with inline citations | Semantic retrieval over a vetted KB (Supabase pgvector) |
| Deterministic emergency gate + scope refusal | Server-side orchestration in HIPAA-eligible infra (Edge Functions) |
| Structured JSON contract, persistence, accessible UI | Verified Supabase-JWT auth replacing the shared-secret gate |

---

## Architecture

The browser is a **thin client** — it holds no secrets and never talks to the model or
database directly. All logic and secrets live server-side in the orchestration layer.

![Architecture](./assets/architecture.png)

`front end → webhook (auth) → deterministic emergency router → retrieve from DB → generate (grounded) → parse → persist → respond`

Each tool owns one lane: **Lovable** = UI · **Make** = orchestration + secrets · **Supabase** = data + retrieval + row-level tenant isolation · **Gemini** = generation (called only by Make).

---

## It works — evidence

| Grounded reply + citations | Scope refusal | Emergency gate |
|---|---|---|
| ![Grounded](./assets/grounded.png) | ![Refusal](./assets/refusal.png) | ![Emergency](./assets/emergency.png) |
| Sourced answer + citation chip, live safety trace | Dosing question declined, redirected to care team | Red-flag → escalation, **model never called** |

**Published-app Lighthouse audit:**

![Lighthouse](./assets/lighthouse.png)

**10 / 10 test scenarios pass** — grounded RAG, scope refusal, emergency gate, keyboard-only,
screen reader, 200% zoom, mobile, reduced motion, Lighthouse (Perf 98 · A11y 96 · Best Prac 100 · SEO 100),
and backend-down resilience. Full breakdown in the [case study PDF](./Northstar_Case_Study.pdf).

---

## Responsible AI (the centerpiece)

- **Deterministic safety gate** — red-flag detection in ordinary code, *before* the model. A crisis is never "the model deciding to be safe" — the rule fires first, by construction.
- **Navigation, not diagnosis** — clinical-judgment requests are refused and redirected to the care team.
- **Privacy by design** — data minimisation; **Make is deliberately excluded from the production PHI path** (not HIPAA-eligible, no BAA, retains payload logs); production uses Bedrock + BAA and Supabase's HIPAA add-on.
- **Accessibility** — WCAG 2.1 AA; the screen-reader experience mirrors the safety architecture (polite for replies, assertive alert for emergencies).

---

## Engineering log (a selection)

Real problems, found and fixed through live testing:

| Problem | Fix |
|---|---|
| Lovable wanted to auto-provision its own backend | Forced "connect my own Supabase, no Lovable Cloud" from prompt one |
| Model received an empty SOURCES block (nested-array mis-mapping) | Reshaped the DB function to return one pre-formatted `sources_text` string |
| A new field wasn't selectable in the orchestrator | Re-ran the module to force it to re-learn its cached output schema |
| Emergency messages slipped to the AI branch | Switched route to pattern-match on lower-cased input; set normal route as fallback |
| Front end showed "invalid response" on some replies | Normalised to always-valid JSON; made the client tolerant of string-or-array |
| Secrets were hardcoded in synced source | Externalised webhook URL + auth token to env vars before making the repo public |

More in the [full case study](./Northstar_Case_Study.pdf).

---

## Known limitations & roadmap

- **Retrieval recall** — lexical search over synthetic seed docs misses some in-scope questions → production uses semantic (pgvector) retrieval over a real KB.
- **Crisis vs. medical copy** partly hardcoded → pass classification through for precise 988 vs 911.
- **Soft auth** (shared secret) → verified Supabase-JWT auth in production.
- **One minor contrast item** flagged by Lighthouse (Accessibility 96, not 100) — noted openly rather than hidden.
- **Next build:** an eval harness (golden dataset + rubric) to instrument safety and retrieval quality.

---

## Repository contents

- [`Northstar_Case_Study.pdf`](./Northstar_Case_Study.pdf) — the full case study
- [`assets/`](./assets) — screenshots & architecture diagram
- [`make/`](./make) — scrubbed Make orchestration blueprint (secrets removed)
- [`supabase/schema.sql`](./supabase/schema.sql) — tables + retrieval function (no data/keys)
- `src/` — front-end source (synced from Lovable; secrets externalised to env vars)

---

## Disclaimer

Northstar is an independent portfolio project. It is a prototype on synthetic data and is
**not a medical device, not clinical software, and not a substitute for professional care.**

---

*Built with AI assistance (disclosed): Lovable (front end), Make AI assistant (scenario scaffold),
Gemini (runtime), and an AI build/PM thinking partner. All product decisions, responsible-AI
design, and fixes were directed and verified by the author — Manoj Kumar P M.*

# Pipeline and workflow improvements (hand-off notes)

Status Dec 2026. No behaviour change here except the CI workflow.

## Done

- **CI** (`.github/workflows/ci.yml`): `npm ci`, `npm run check`, `npm test` on
  ubuntu-latest / Node 22. Locally on Windows: check 0 errors; tests 460 pass,
  3 fail for platform reasons (symlink EPERM, local-server fetch timing, one
  cp1252 decoding case) — confirm they pass on the first ubuntu run.
- `frame-ancestors 'self'` + COOP are on the hosted headers (Cloudflare side).

## Open — pipeline (highest value first)

1. **Publish the hosted handler `functions/api/translate.ts`.** The repo comment
   in `src/engine.ts` points to it, but only `functions/lib/*` is committed. Its
   request validation, body cap (8 texts / 25k chars), rate limits, retry ladder
   and DeepL unlock gating cannot be reviewed or tested. Add server tests beside
   the existing 52 client test files.
2. **Translation memory.** Cache by key = hash(source text, source lang, target
   lang, mode, glossary, model route). Store in IndexedDB (download copy) or
   memory (hosted). Reuse on Resume, duplicate paragraphs and re-imported
   documents; skips whole batches and saves Workers AI budget. `job-controller`
   already keeps completed rows per run — this extends it across runs.
3. **Term pre-pass (glossary discovery).** Before translating, scan the source
   for repeated multi-word terms, acronyms and names; propose glossary entries
   the user confirms once; send as `glossary` (server and engine already accept
   it). Cuts inconsistent renderings that the per-row checks then have to flag.
4. **Document-level QA after translation.** `functions/lib` checks run on one row
   at a time. Add whole-document checks: numbers, dates, amounts and proper
   names should appear the same count and in the same order as the source; flag
   rows that break it. (Deterministic, cheap, big reviewer win.)
5. **Row provenance badges.** The API already returns `quality.routes`
   (primary/secondary/floor) and `quality.degraded`. Mark rows served by the
   secondary or floor model in the review table so people spend attention there.
6. **Incremental re-translation.** On a revised document, hash paragraphs, translate
   only changed ones, reuse the rest. Useful after the upstream edits a clause.
7. **Placeholder collision guard.** `substituteRedactionLabels` maps labels to
   `⟦0⟧…`; a source that literally contains `⟦0⟧` would be rewritten on restore.
   Pick a delimiter absent from the source, or track occurrences.
8. **Long single texts.** 20k chars is accepted by the server (verified) and is a
   lot to demand from the secondary/floor model; lower the split (≈4–6k) or add a
   length round-trip check.

## Open — hosted service / server side (not in this repo)

- Rate limiting on `/api/translate` (it accepts 20 parallel requests, returns no
  rate-limit headers, CORS `*`) and a daily Workers AI budget alert.
- Server handler source in the repo (see 1).
- DeepL unlock token issuance/rotation policy.

## Open — batching

`MAX_PROXY_BATCH_CONCURRENCY = 1` in `src/engine.ts` (line ~225). Sequential
batches are deliberate; `scripts/tests/engine-resume.test.mts` (~lines 311, 553)
assumes it. A probe of the hosted endpoint returned 200 for 20 concurrent
requests, so 2 is likely safe — change the constant and those two test comments
together, and watch for 429s.

## Open — workflow (user-facing)

- Multi-file: MAX_IMPORT_FILES is 10 and files are translated one after another;
  show a queue with per-file state and let one finish while the next starts.
- Cost/volume estimate before running (chars, batches, expected minutes).
- Export of the glossary so a second translator gets the same terms.
- After "Translation for Translator" lands, pass its flagged rows into this app's
  review table (both use `functions/lib` rule names).

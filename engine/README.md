# Two Column Local MT engine

Translates on your own computer with Ollama. **It never falls back to a cloud
service.**

It uses a model named **`twocolumn-mt`**, built from `qwen3.5:9b`.

## Prerequisites

1. [Ollama](https://ollama.com) installed and running
2. Base model pulled: `ollama pull qwen3.5:9b`
3. Named model created: `npm run engine:setup`
4. Repo deps: `npm install` (uses `tsx`)

## Start

```bash
npm run engine:setup   # once: builds twocolumn-mt from engine/Modelfile
npm run engine:local   # → http://127.0.0.1:23173/api/translate
```

Optional env:

| Variable | Default | Meaning |
|----------|---------|---------|
| `TWOCOLUMN_ENGINE_PORT` | `23173` | Listen port |
| `OLLAMA_URL` | `http://127.0.0.1:11434` | Ollama API |
| `TWOCOLUMN_MODEL_WAIT_MS` | `280000` | How long a request may wait for other programs and for the model to load. The 90-second limit starts with the first word of the answer |
| `TWOCOLUMN_OLLAMA_MODEL` | `twocolumn-mt` | Named model |
| `TWOCOLUMN_BASE_MODEL` | `qwen3.5:9b` | Base for `engine:setup` only |
| `TWOCOLUMN_READER_MODEL` | `gemma4:12b` | Model for the second read |

## App usage

In Two Column UI, choose **Local (Ollama)**. The client posts to
`http://127.0.0.1:23173` only — not `twocolumn.russkysong.com`. If that port is
taken, the process prints the port it bound; open the app with `#engine=`
set to that port.

## Second read (optional)

After a local translation, the review can ask another installed model to compare
each row with its source (`POST /api/check`, one row per request). It marks
differences in meaning and never changes text. It needs `gemma4:12b` in Ollama
(about 8 GB); without it the rest of Local mode works as before.

The reader first translates the row itself without seeing the draft, then compares
the two versions and goes back to the source where they differ. Shown only the
draft, it tends to agree with it. It still misses a fault that its own version
shares, so a row without a note is not proof that the row is right.

It also objects to harmless synonyms. Each note is therefore asked about twice
more, once with the note and once with the two phrases alone. If both answers say
that nothing is wrong, the note gets `unsure: true`: the app shows it as "not
sure" and does not rewrite the row because of it.

The app also sends the marks of the word checks that are often wrong (`marks`: a
missing or added "not", a number, a list, "if", business days). If the reader
finds no difference in the row and holds a mark to be a false alarm, the row gets
a second note that says so. The mark itself stays. Other marks are not sent,
because the reader misses faults such as "protocol" for "minutes".

"Fix marked rows" asks the translating model for a second draft of each marked
row and sends the notes with it (`faults` in `POST /api/translate`, one row per
request). The new draft is used only if the word checks and the second reader
find nothing in it. Rows you edited are left alone. Rows that are still wrong get
one draft from the reading model (`byReader: true`, only with `faults`).

## Rule pack

Prompts and fidelity repairs live in `functions/lib/mt-rules.ts`. The Modelfile
SYSTEM line is a short bias; the full system prompt comes from
`buildLocalSystemPrompt` for each request.

## Health

```bash
curl -s http://127.0.0.1:23173/health
```

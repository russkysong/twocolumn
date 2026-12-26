# Choose your path

Two Column offers three ways to work. Pick what matches how you use the tool.

## Path 1 — Translate documents (most users)

**Best for:** A full-document machine draft in Word’s two-column layout.

**Engine:** Two Column’s **built-in** translator (Cloudflare Workers AI). No API key.

**Start:** [https://twocolumn.russkysong.com/app/](https://twocolumn.russkysong.com/app/)

---

## Path 2 — Your AI agent + Two Column format

**Best for:** Translators who already use **ChatGPT, Cursor**, or a similar AI
agent for prep, review, terminology, or translating passages in chat.

**Engine:** **Whatever you use today** — your AI agent’s model and
subscription. Not Two Column’s web engine.

**Kit:** Instructions + knowledge files → paste/upload into your AI agent.

**Start:** [`ai-agent-kit.md`](ai-agent-kit.md) (see
[`ai-tools.md`](../consumer/ai-agent-kit/knowledge/ai-tools.md))

---

## Path 3 — Run or change the code

**Best for:** Running Two Column from source, local translation with Ollama, or changing the code (`src/`, `engine/`, `functions/lib/`).

**Start:** [README](../README.md)

---

## Quick comparison

| | Path 1 App | Path 2 Your AI agent | Path 3 Dev |
|--|------------|----------------------|------------|
| **Translate whole file** | Yes (built-in MT) | Optional in chat; app often faster |
| **Engine** | Two Column proxy | Your AI agent’s model |
| **API key for MT** | None | Your provider’s account (if any) |
| **Review / QA** | Word | Your AI agent + kit |
| **Install** | None | Paste + upload kit |

## Not sure?

- Full file, keyless MT → **Path 1**
- You live in ChatGPT / Cursor / another AI agent → **Path 2**
- Local translation or a code change → **Path 3**

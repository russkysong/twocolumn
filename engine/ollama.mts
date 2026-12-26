/**
 * One chat request to Ollama. The answer is streamed so that two limits can be
 * told apart: Ollama serves one model at a time here, so a request may wait
 * for another program and then for the model to load. Giving up during that
 * wait makes Ollama throw the half-loaded model away, and the next attempt
 * starts from nothing. Only the writing itself has the short limit.
 */
const WAIT_MS = Number(process.env.TWOCOLUMN_MODEL_WAIT_MS || 280_000)

export class OllamaError extends Error {
  readonly status: number
  constructor(status: number, detail = '') {
    super(`ollama_http_${status}${detail ? `: ${detail.slice(0, 200)}` : ''}`)
    this.status = status
  }
}

/** Waiting left to one app request, which may need several answers: the app has one limit for all of them. */
export interface Waiting { leftMs: number }
export const newWaiting = (): Waiting => ({ leftMs: WAIT_MS })

/** The model is busy: this request, or the ones before it, used up the waiting time. Ollama's own full queue is 503. */
export const isBusy = (e: unknown) => e instanceof OllamaError && (e.status === 504 || e.status === 503)

/** The model this engine used last. */
let loaded: unknown

/** An idle model stays in memory until its keep-alive time is over, and where only one fits, the next model waits
 * that long. So the engine sends away the one it brought in itself, never a model it has not used. */
async function makeRoom(url: string, model: unknown, signal?: AbortSignal): Promise<void> {
  const last = loaded
  loaded = model
  if (!last || !model || last === model) return
  await fetch(`${url}/api/generate`, { method: 'POST', headers: { 'content-type': 'application/json' }, signal, body: JSON.stringify({ model: last, keep_alive: 0 }) })
    .then((res) => res.arrayBuffer()).catch(() => {})
}

export async function chat(url: string, body: { model?: string; [key: string]: unknown }, writeMs: number, signal?: AbortSignal, waiting = newWaiting()): Promise<string> {
  const limit = new AbortController()
  const abort = () => limit.abort()
  const asked = performance.now()
  let timer = setTimeout(abort, waiting.leftMs)
  let writing = false
  try {
    await makeRoom(url, body.model, signal ? AbortSignal.any([signal, limit.signal]) : limit.signal)
    const res = await fetch(`${url}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: signal ? AbortSignal.any([signal, limit.signal]) : limit.signal,
      body: JSON.stringify({ ...body, stream: true }),
    })
    if (!res.ok) throw new OllamaError(res.status, await res.text().catch(() => ''))
    let answer = ''
    let rest = ''
    let done = false
    let full = false
    const take = (line: string) => {
      if (!line.trim()) return
      const part = JSON.parse(line) as { message?: { content?: string }; error?: string; done?: boolean; done_reason?: string }
      if (part.error) throw new OllamaError(500, part.error)
      answer += part.message?.content ?? ''
      done ||= part.done === true
      full ||= part.done_reason === 'length'
    }
    const decoder = new TextDecoder()
    for await (const bytes of res.body!) {
      if (!writing) {
        writing = true
        // Even a loaded model needs a moment before its first word.
        waiting.leftMs = Math.max(WAIT_MS / 10, waiting.leftMs - (performance.now() - asked))
        clearTimeout(timer)
        timer = setTimeout(abort, writeMs)
      }
      const lines = (rest + decoder.decode(bytes, { stream: true })).split('\n')
      rest = lines.pop()!
      lines.forEach(take)
    }
    take(rest + decoder.decode())
    // A connection that ends early leaves a cut sentence that looks complete.
    if (!done) throw new OllamaError(502, 'answer cut off')
    if (full) throw new OllamaError(422, 'answer reached its length limit')
    return answer
  } catch (e) {
    if (!writing && limit.signal.aborted) throw new OllamaError(504, 'the model did not start')
    throw e
  } finally {
    clearTimeout(timer)
  }
}

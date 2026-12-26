<script lang="ts">
  import { onMount } from 'svelte'
  import type { GlossaryEntry } from './glossary'
  import type { LangPair } from './langs'
  import { clearedMarks, keyOf, markedRows, readerStatus, readRows, unreadRows, unsureRows, type ReaderNotes, type ReaderRow } from './second-reader'

  // A second local model compares the finished draft with its source, row by
  // row. Its notes join the review's other warnings.
  let { rows, pair, terms, notes, onNotes, fixable, onFix, rowNumber, disabled = false }: {
    rows: ReaderRow[]
    pair: LangPair
    terms: readonly GlossaryEntry[]
    notes: ReaderNotes
    onNotes: (notes: ReaderNotes) => void
    /** Marked rows that a new draft may replace, given the ones already tried. */
    fixable: (tried: ReadonlySet<string>) => ReaderRow[]
    /** Returns the blocks that got a new draft. */
    onFix: (rows: ReaderRow[], signal: AbortSignal, onNote: (key: string, notes: string[]) => void, onProgress: (done: number, total: number) => void) => Promise<{ fixed: ReadonlySet<string>; error?: unknown }>
    /** The number the review shows for a block. */
    rowNumber: (blockIndex: number) => number
    disabled?: boolean
  } = $props()

  let status = $state<{ model: string; installed: boolean } | null>(null)
  let running = $state<AbortController | null>(null)
  let done = $state(0)
  let total = $state(0)
  let secondsLeft = $state(0)
  let message = $state('')
  let fixing = $state(false)
  let tried = $state.raw<ReadonlySet<string>>(new Set())
  let toFix = $derived(fixable(tried))
  /** Rows the model could not read. They must not hold up the others or the fixes. */
  let unreadable = $state.raw<ReadonlySet<string>>(new Set())
  let unread = $derived(unreadRows(rows, notes).filter((row) => !unreadable.has(keyOf(row))))
  let failed = $derived(unreadRows(rows, notes).filter((row) => unreadable.has(keyOf(row))))
  let notRead = $derived(failed.length)
  let marked = $derived(markedRows(rows, notes))
  let cleared = $derived(clearedMarks(rows, notes))
  let unsure = $derived(unsureRows(rows, notes))

  onMount(() => {
    void look()
    return () => running?.abort()
  })

  const look = async () => { if (!status?.installed) status = await readerStatus() }

  async function read(work: ReaderRow[]) {
    const stop = new AbortController()
    const next = new Map(notes)
    const started = performance.now()
    running = stop
    done = 0
    total = work.length
    message = ''
    try {
      const skipped = await readRows(work, pair, terms, stop.signal, (key, found) => {
        next.set(key, found)
        done += 1
        secondsLeft = ((performance.now() - started) / 1000 / done) * (total - done)
        onNotes(new Map(next))
      })
      unreadable = new Set([...unreadable, ...skipped])
    } catch (e) {
      if (!stop.signal.aborted) message = e instanceof Error ? e.message : 'The second reader stopped.'
    } finally {
      running = null
    }
  }

  const rowList = (numbers: number[]) => {
    const shown = numbers.sort((a, b) => a - b).slice(0, 12).join(', ')
    return `row${numbers.length === 1 ? '' : 's'} ${shown}${numbers.length > 12 ? ` and ${numbers.length - 12} more` : ''}`
  }

  async function fix() {
    const stop = new AbortController()
    const work = toFix
    const next = new Map(notes)
    running = stop
    fixing = true
    done = 0
    total = work.length * 2
    message = ''
    try {
      const { fixed, error } = await onFix(work, stop.signal, (key, found) => next.set(key, found), (at, all) => {
        done = at
        total = all
      })
      onNotes(next)
      // One table can have cells of both kinds.
      const numbers = (isFixed: boolean) => [...new Set(work.filter((row) => fixed.has(keyOf(row)) === isFixed).map((row) => row.blockIndex))].map(rowNumber)
      const renewed = numbers(true)
      const now = new Set(rows.map(keyOf))
      const edited = [...new Set(work.filter((row) => !fixed.has(keyOf(row)) && !now.has(keyOf(row))).map((row) => row.blockIndex))].map(rowNumber)
      const kept = numbers(false).filter((number) => !edited.includes(number))
      const stopped = !!error || stop.signal.aborted
      if (!stopped) tried = new Set([...tried, ...work.map(keyOf)])
      message = [
        renewed.length ? `New draft in ${rowList(renewed)}.` : '',
        edited.length ? `Your edit in ${rowList(edited)} was kept.` : '',
        stopped ? (stop.signal.aborted ? 'Stopped.' : error instanceof Error ? error.message : 'The new drafts stopped.')
          : kept.length ? `${rowList(kept).replace('row', 'Row')} still ${kept.length === 1 ? 'has' : 'have'} a mark: the new draft was no better.` : '',
      ].filter(Boolean).join(' ')
    } catch (e) {
      if (!stop.signal.aborted) message = e instanceof Error ? e.message : 'The new drafts stopped.'
    } finally {
      running = null
      fixing = false
    }
  }

  const left = (seconds: number) => (seconds < 60 ? 'under a minute left' : `about ${Math.round(seconds / 60)} min left`)
</script>

<svelte:window onfocus={() => void look()} />

{#if status && rows.length > 0}
  <section class="second-read" aria-label="Second read">
    <div>
      <strong>Second read</strong>
      <p role="status">
        {#if !status.installed}Another model on this computer can compare each row with its source. It needs {status.model} in Ollama.
        {:else if fixing}Writing and checking new drafts: {Math.round((done / Math.max(1, total)) * 100)}%
        {:else if running}{done} of {total} rows{done >= 3 ? ` · ${left(secondsLeft)}` : ''}
        {:else if message}{message}
        {:else if unread.length === 0}{notRead ? `${rows.length - notRead} of ${rows.length} rows read; ${notRead} could not be read.` : 'All rows read.'} {marked === 0 ? (unsure ? 'No clear differences found.' : 'No differences found.') : `The second reader marked ${marked}.`}{unsure ? ` It is not sure about ${unsure}${marked ? ' more' : ''}.` : ''}{cleared ? ` ${cleared} warning${cleared === 1 ? ' is probably a false alarm' : 's are probably false alarms'}.` : ''}
        {:else if unread.length < rows.length}{rows.length - unread.length - notRead} rows read, {marked} marked by the second reader. {unread.length} left or edited since.
        {:else}Another model on this computer compares each row with its source and marks differences in meaning.{/if}
      </p>
    </div>
    {#if status.installed}
      {#if running}<button onclick={() => running?.abort()}>Stop</button>
      {:else if unread.length > 0}<button onclick={() => read(unread)} {disabled}>Read {unread.length} row{unread.length === 1 ? '' : 's'}</button>
      {:else if toFix.length > 0}<button onclick={fix} {disabled} title="The engine is told what was wrong. A new draft is used only when no check objects to it.">Fix {toFix.length} marked row{toFix.length === 1 ? '' : 's'}</button>
      {:else if notRead > 0}<button onclick={() => read(failed)} {disabled}>Try {notRead} row{notRead === 1 ? '' : 's'} again</button>{/if}
    {/if}
  </section>
{/if}

<style>
  .second-read { display: flex; align-items: center; justify-content: space-between; gap: 1rem; margin-bottom: 1rem; padding: 0.75rem 1rem; border: 1px solid var(--border); font-size: 15px; line-height: 1.4; }
  p { margin: 0.15rem 0 0; }
  button { flex: none; min-height: 44px; padding: 0 1rem; border: 1px solid currentColor; background: none; color: inherit; font: inherit; font-weight: 600; cursor: pointer; }
  button:disabled { opacity: 0.5; cursor: default; }
</style>

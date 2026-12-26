<script lang="ts">
  import { countTranslatables, type Job } from './jobs'
  import type { JobController } from './job-controller.svelte'
  import { detectExt, formatBytes } from './file-meta'
  import { pairLabel } from './langs'

  // Compact lane for one document in the multi-file (offline) view: a proof
  // card (thumbnail / format badge, size, row count) + a thin determinate
  // progress bar with % and time-left + per-lane controls. Clicking the lane
  // body expands it into the rich JobDetail (handled by the parent). All state
  // lives on the Job and its JobController; this component only renders and
  // forwards clicks — matching JobDetail's presentational contract.
  let {
    job,
    ctrl,
    onExpand,
    onRetry,
    onResume,
    onFinishBlank,
    onDownload,
    onRemove,
  }: {
    job: Job
    ctrl: JobController
    onExpand: () => void
    onRetry: () => void
    onResume: () => void
    onFinishBlank: () => void
    onDownload: () => void
    onRemove: () => void
  } = $props()

  // A refused file has no supported type, so it shows its own ending.
  let ext = $derived(detectExt(job.file.name) ?? job.file.name.match(/\.([^.]{1,5})$/)?.[1] ?? 'file')
  let isPdf = $derived(ext === 'pdf')
  // Determinate bar only means something once translating/done; before that the
  // track sits empty. A done job reads 100%.
  let pct = $derived(job.status === 'done' ? 100 : ctrl.pct)
  let showBar = $derived(
    job.status === 'translating' || job.status === 'paused-offline' || job.status === 'done',
  )

  const STATUS_LABEL: Record<Job['status'], string> = {
    parsing: 'Reading…',
    ready: 'Ready',
    translating: 'Translating',
    'paused-offline': 'Paused — offline',
    error: 'Failed',
    done: 'Done',
  }
</script>

<div
  class="lane"
  class:lane--error={job.status === 'error'}
  class:lane--done={job.status === 'done'}
>
  <!-- Lane body is the expand target. A button wrapper would swallow the
       per-lane action buttons, so the body is a role=button region and the
       controls sit outside it. -->
  <button
    type="button"
    class="lane-body"
    onclick={onExpand}
    title="Click to expand the full progress view"
    aria-label={`Expand ${job.file.name}`}
  >
    {#if isPdf && job.thumb}
      <img class="lane-thumb lane-thumb--img" src={job.thumb} alt="" />
    {:else if isPdf}
      <div class="lane-thumb lane-thumb--skeleton" aria-hidden="true"></div>
    {:else}
      <div class="lane-thumb lane-thumb--format">
        <span class="lane-ext">{ext.toUpperCase()}</span>
      </div>
    {/if}

    <div class="lane-meta">
      <div class="lane-top">
        <span class="lane-name" title={job.file.name}>{job.file.name}</span>
        <span class="lane-status lane-status--{job.status}">{job.status === 'paused-offline' && job.error ? 'Paused — service' : STATUS_LABEL[job.status]}</span>
      </div>
      <div class="lane-sub">
        <span class="lane-badge">{ext.toUpperCase()}</span>
        <span class="lane-size">{formatBytes(job.sizeBytes)}</span>
        {#if job.status === 'parsing'}
          <span class="lane-count lane-count--skeleton"></span>
        {:else if job.blocks}
          {@const n = countTranslatables(job.blocks)}
          <span class="lane-count">{n} row{n === 1 ? '' : 's'}</span>
          {#if job.pair}<span class="lane-count">{pairLabel(job.pair)}</span>{/if}
        {/if}
        {#if (job.status === 'error' || job.status === 'paused-offline' || job.status === 'done') && job.error}
          <span class="lane-err" title={job.error}>{job.error}</span>
        {/if}
      </div>

      {#if showBar}
        <div class="lane-bar-row">
          <div class="lane-bar" aria-hidden="true">
            <div class="lane-bar-fill" style="width: {pct}%"></div>
          </div>
          <span class="lane-pct">{pct}%</span>
          {#if job.status === 'translating'}
            <span class="lane-eta">{ctrl.etaDisplay}</span>
          {/if}
        </div>
      {/if}
    </div>
  </button>

  <!-- Per-lane controls. Which appear depends on the job's own status, so one
       lane failing/pausing surfaces its own Retry/Resume without touching the
       others. -->
  <div class="lane-controls">
    {#if job.status === 'paused-offline'}
      <button class="lane-ctrl lane-ctrl--accent" onclick={onResume}>Resume</button>
      {#if job.refusedRows}
        <button class="lane-ctrl" onclick={onFinishBlank}>Finish with {job.refusedRows} blank</button>
      {/if}
    {/if}
    {#if job.status === 'error'}
      <button class="lane-ctrl lane-ctrl--accent" onclick={onRetry}>Retry</button>
    {/if}
    {#if job.status === 'done'}
      <button class="lane-ctrl" onclick={onDownload}>Download</button>
    {/if}
    <button
      class="lane-ctrl lane-ctrl--icon"
      onclick={onRemove}
      title="Remove this file"
      aria-label={`Remove ${job.file.name}`}
    >✕</button>
  </div>
</div>

<style>
  .lane {
    display: flex;
    align-items: stretch;
    gap: 0.6rem;
    padding: 0.7rem 0.85rem;
    border: 1px solid var(--border);
    border-radius: var(--r-lg);
    background: var(--bg-alt);
    transition: border-color var(--dur-fast);
  }
  .lane:hover {
    border-color: var(--border-strong);
  }
  .lane--error { border-color: var(--error); }

  /* Body = the expand target. Reset the base button chrome so it reads as a
     row, not a button. */
  .lane-body {
    all: unset;
    cursor: pointer;
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
    flex: 1 1 auto;
    min-width: 0;
    padding: 0.1rem;
    border-radius: var(--r-sm);
  }
  .lane-body:focus-visible {
    outline: var(--focus-ring);
    outline-offset: var(--focus-offset);
  }

  /* Thumbnail / format card — same proportions as the single-doc proof card. */
  .lane-thumb--img {
    flex: 0 0 auto;
    width: 42px;
    height: auto;
    border: 1px solid var(--border);
    border-radius: var(--r-sm);
    display: block;
    object-fit: cover;
  }
  .lane-thumb--format {
    flex: 0 0 auto;
    width: 42px;
    height: 52px;
    border: 1px solid var(--border);
    border-radius: var(--r-sm);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .lane-ext {
    font-size: 0.6875rem;
    font-weight: 700;
    color: var(--text);
  }
  .lane-thumb--skeleton {
    flex: 0 0 auto;
    width: 42px;
    height: 52px;
    border-radius: var(--r-sm);
    background: var(--border);
    animation: lane-shimmer 1.4s ease-in-out infinite alternate;
  }
  @keyframes lane-shimmer {
    from { opacity: 0.6; }
    to   { opacity: 1; }
  }
  @media (prefers-reduced-motion: reduce) {
    .lane-thumb--skeleton { animation: none; }
  }

  .lane-meta {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    min-width: 0;
    flex: 1 1 auto;
  }
  .lane-top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.6rem;
  }
  .lane-name {
    font-weight: 700;
    letter-spacing: -0.005em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }
  .lane-status {
    flex: 0 0 auto;
    font-size: var(--fs-micro);
    font-weight: 500;
    color: var(--text-faint);
  }
  .lane-status--translating { color: var(--text); }
  .lane-status--done { color: var(--text); }
  .lane-status--error { color: var(--error); }
  .lane-status--paused-offline { color: var(--text-muted); }

  .lane-sub {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    min-width: 0;
  }
  .lane-badge {
    font-size: var(--fs-micro);
    font-weight: 700;
    color: var(--text);
  }
  .lane-size,
  .lane-count {
    font-size: var(--fs-micro);
    color: var(--text-faint);
  }
  .lane-count--skeleton {
    width: 3.5rem;
    height: 0.7rem;
    border-radius: var(--r-sm);
    background: var(--border);
    animation: lane-shimmer 1.4s ease-in-out infinite alternate;
  }
  .lane-err {
    font-size: var(--fs-micro);
    color: var(--error);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
    max-width: 100%;
  }

  /* Thin determinate bar + % + eta — the at-a-glance state of this lane. */
  .lane-bar-row {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    margin-top: 0.15rem;
  }
  .lane-bar {
    flex: 1 1 auto;
    height: 4px;
    border-radius: var(--r-pill);
    background: var(--border);
    overflow: hidden;
    min-width: 0;
  }
  .lane-bar-fill {
    height: 100%;
    background: var(--text);
    transition: width var(--dur-slow) var(--ease-out);
  }
  .lane-pct {
    flex: 0 0 auto;
    font-size: var(--fs-micro);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    min-width: 2.5em;
    text-align: right;
  }
  .lane-eta {
    flex: 0 0 auto;
    font-size: var(--fs-micro);
    color: var(--text-faint);
    font-variant-numeric: tabular-nums;
  }

  /* Controls column. */
  .lane-controls {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    flex: 0 0 auto;
  }
  .lane-ctrl {
    min-height: var(--control-height);
    min-width: var(--control-height);
    padding: 0.35rem 0.7rem;
    font-size: var(--fs-sm);
    font-family: inherit;
    cursor: pointer;
    border: 1px solid var(--border-strong);
    background: var(--bg-alt);
    color: var(--text);
    border-radius: var(--r-sm);
    transition:
      border-color var(--dur-fast),
      background var(--dur-fast),
      color var(--dur-fast);
  }
  .lane-ctrl:hover:not(:disabled) {
    border-color: var(--text);
  }
  .lane-ctrl--accent {
    background: var(--mark);
    color: var(--text);
    border: 2px solid var(--text);
    font-weight: 700;
  }
  .lane-ctrl--accent:hover:not(:disabled) {
    background: var(--text);
    color: var(--bg);
  }
  .lane-ctrl--icon {
    padding: 0.35rem 0.55rem;
    color: var(--text-muted);
    border-color: var(--border);
  }
  .lane-ctrl--icon:hover:not(:disabled) {
    color: var(--error);
    border-color: var(--error);
    background: var(--bg-alt);
  }

  @media (max-width: 640px) {
    .lane {
      flex-direction: column;
    }
    .lane-controls {
      justify-content: flex-end;
    }
    .lane-top { flex-direction: column; gap: 0.2rem; }
    .lane-name { white-space: normal; overflow-wrap: anywhere; }
  }
</style>

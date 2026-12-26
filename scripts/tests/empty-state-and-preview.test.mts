/**
 * Empty-state headline + Preview canvas structure.
 *
 * Drives the shipped sources (App.svelte) — not a re-implementation.
 * Layout overflow is covered by scripts/devtools/preview-layout-proof.mjs (headless Chrome).
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const appUrl = new URL('../../src/App.svelte', import.meta.url)

const OLD_HEADLINE = /Drop the original,\s*get the draft beside it/i

test('empty-state drop headline is short upload copy, not marketing slogan', async () => {
  const source = await readFile(appUrl, 'utf8')
  // Drag idle copy in the single-doc empty state.
  assert.match(source, /drop-main.*Drop a document/)
  assert.doesNotMatch(source, OLD_HEADLINE)
  // Drag-active copy stays terse.
  assert.match(source, /Drop to add/)
})

test('preview section keeps sample rows, dismiss, and two-column cells', async () => {
  const source = await readFile(appUrl, 'utf8')
  assert.match(source, /section class="preview"/)
  assert.match(source, /onclick=\{clearPreview\}/)
  assert.match(source, /preview-cell src/)
  assert.match(source, /preview-cell tgt/)
  assert.match(source, /function clearPreview\(\)/)
  assert.match(source, /async function runPreview\(\)/)
  assert.match(source, /function pickPreviewSample\(\)/)
})

test('preview run wires the same progress/ETA loading path as full translate', async () => {
  const app = await readFile(appUrl, 'utf8')
  const detail = await readFile(new URL('../../src/JobDetail.svelte', import.meta.url), 'utf8')
  const timing = await readFile(new URL('../../src/progress-timing.ts', import.meta.url), 'utf8')

  // runPreview seeds work-only progress + samples and hooks onProgress/onItem.
  assert.match(app, /async function runPreview\(\)[\s\S]*?countTranslationWork\(sample\)/)
  assert.match(app, /async function runPreview\(\)[\s\S]*?progress = \{ done: 0, total: workTotal \}/)
  assert.match(app, /async function runPreview\(\)[\s\S]*?onProgress:/)
  assert.match(app, /async function runPreview\(\)[\s\S]*?onItem:/)
  assert.match(app, /async function runPreview\(\)[\s\S]*?startElapsedTicker\(\)/)
  assert.match(app, /resolveEtaMs/)
  assert.match(app, /countTranslationWork/)

  // Loading center shows for preview, not only full translate.
  assert.match(detail, /\(translating \|\| previewing\) && progress/)
  assert.match(detail, /previewing \? 'Previewing'/)
  assert.match(detail, /expect about \{etaDisplay\}/)
  // Ring uses time+ETA blended displayPct, not frozen done/total alone.
  assert.match(detail, /ringPct = displayPct/)
  assert.match(detail, /: '(?:estimated|of ETA)'}/)

  // Baseline prior + time-based ring are real shipped code, not stubs.
  assert.match(timing, /export function baselineRemainingMs/)
  assert.match(timing, /export function resolveEtaMs/)
  assert.match(timing, /export function displayProgressPct/)
  assert.match(app, /displayProgressPct/)
})

test('loaded To-select shows the repaired target when source would collide', async () => {
  const source = await readFile(appUrl, 'utf8')
  assert.match(source, /title="Target language"[\s\S]*?value=\{effectiveTarget\}/)
  assert.match(source, /selected=\{id === effectiveTarget\}/)
  assert.match(source, /pairFallbackTarget\(effectiveSource\)/)
  assert.match(
    source,
    /targetChoice === effectiveSource[\s\S]*?(?:translating into|the target falls back to) \{LANGS\[effectiveTarget\]\.label\}/,
  )
})

test('zip parse errors stay user-facing and never include a JSZip URL', async () => {
  const source = await readFile(appUrl, 'utf8')
  assert.match(source, /central directory\|is this a zip file/)
  assert.match(source, /This file isn't a valid \.docx or \.hwpx\./)
  assert.doesNotMatch(source, /stuk\.github\.io/)
})

test('empty loaded file names missing text instead of asking for a drop', async () => {
  const source = await readFile(appUrl, 'utf8')
  assert.match(source, /This file has no translatable text\./)
  assert.match(source, /fileName \|\| currentFile/)
  assert.match(source, /Drop a \.docx, \.hwpx, \.pdf, \.txt, \.html, or \.md first\./)
})

test('expanded multi-file lane shows the job error banner', async () => {
  const source = await readFile(appUrl, 'utf8')
  // Ready-lane Preview failures keep status `ready` but still set job.error.
  assert.match(
    source,
    /ej\.error && ej\.status !== 'translating' && ej\.status !== 'done'[\s\S]*?class="error"[\s\S]*?\{ej\.error\}/,
  )
})

const read = (path: string) => readFile(new URL(`../../${path}`, import.meta.url), 'utf8')

function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!
  }
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

test('the shared palette keeps text and control outlines readable', async () => {
  const theme = new Map([...(await read('src/theme.css')).matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1]!, m[2]!]))
  const color = (name: string) => theme.get(name) ?? assert.fail(`${name} is missing`)
  for (const ink of ['--text', '--text-muted', '--text-faint', '--error', '--warning']) {
    for (const surface of ['--bg', '--bg-alt', '--mark-soft', '--mark-row']) {
      const ratio = contrast(color(ink), color(surface))
      assert.ok(ratio >= 4.5, `${ink} on ${surface} is ${ratio.toFixed(2)}:1`)
    }
  }
  assert.ok(contrast(color('--text'), color('--mark')) >= 4.5)
  // Control outlines need 3:1 (WCAG 1.4.11).
  assert.ok(contrast(color('--border-strong'), color('--bg')) >= 3)
  assert.match(await read('src/App.svelte'), /\.build-stamp\s*\{[\s\S]*?color:\s*var\(--text-faint\)/)
})

test('app screens take colours and the mark from the shared files', async () => {
  assert.match(await read('src/app.css'), /@import '\.\/theme\.css'/)
  for (const file of ['App', 'JobDetail', 'ReviewWorkspace', 'FileLane']) {
    const source = await read(`src/${file}.svelte`)
    assert.doesNotMatch(source.slice(source.lastIndexOf('<style>')), /#[0-9a-f]{3}|rgba?\(/i, `${file} has its own colour`)
  }
  for (const file of ['App', 'ReviewWorkspace']) {
    const source = await read(`src/${file}.svelte`)
    if (source.includes('class="brand"')) assert.match(source, /import mark from '\.\/icon\.svg'/)
  }
})

<script lang="ts">
  import type { GlossaryEntry } from './glossary'
  import { LANGS, type LangPair } from './langs'

  interface Props {
    terms: GlossaryEntry[]
    pair: LangPair
    disabled: boolean
    onChange: (source: string, wording: string) => void
  }
  let { terms, pair, disabled, onChange }: Props = $props()
  const htmlLang = { kr: 'ko', en: 'en', ru: 'ru', jp: 'ja' }
</script>

{#if terms.length > 0}
  <section class="terms" aria-labelledby="terms-title">
    <h2 id="terms-title">Names and terms</h2>
    <p>Each one keeps the same {LANGS[pair.target].label} wording in every row. Change any wording before you translate. An empty one is taken from the row that defines it.</p>
    <ul>
      {#each terms as term (term.source)}
        <li>
          <label>
            <span lang={htmlLang[pair.source]}>{term.source}</span>
            <input
              type="text"
              lang={htmlLang[pair.target]}
              value={term.target}
              maxlength="80"
              placeholder="From its definition"
              {disabled}
              onchange={(e) => onChange(term.source, e.currentTarget.value.trim())}
            />
          </label>
        </li>
      {/each}
    </ul>
  </section>
{/if}

<style>
  .terms { margin-top: var(--sp-4); padding-top: var(--sp-3); border-top: 1px solid var(--border); font-size: var(--fs-sm); }
  h2 { margin: 0; font-size: var(--fs-sm); font-weight: 500; }
  p { margin: var(--sp-2) 0 0; max-width: 70ch; color: var(--text-muted); }
  ul { margin: var(--sp-3) 0 0; padding: 0; list-style: none; }
  li { border-top: 1px solid var(--border); }
  label { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: center; gap: var(--sp-3); padding: var(--sp-2) 0; }
  label span { overflow-wrap: anywhere; }
  input { width: 100%; min-width: 0; min-height: var(--control-height); padding: 0.45rem 0.5rem; font: inherit; }
</style>

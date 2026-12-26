import assert from 'node:assert/strict'
import test from 'node:test'
import { sourceRunStyle } from '../../src/source-format.ts'
test('safe source run styles retain emphasis without allowing arbitrary CSS', () => {
  const style = sourceRunStyle({ text: 'Important', b: true, i: true, u: true, strike: true, highlight: 'yellow', color: '112233', vert: 'super' })
  for (const value of ['font-weight:700', 'font-style:italic', 'underline line-through', 'background-color:#FFFF00', 'color:#112233', 'vertical-align:super']) assert.ok(style.includes(value))
  assert.equal(sourceRunStyle({ text: 'x', color: 'red;background:url(https://bad.invalid)', highlight: 'url(javascript:bad)' }), '')
  assert.equal(sourceRunStyle({ text: 'x', highlight: 'constructor' }), '')
})

// Appearance colour-maths tests, run with Node's built-in test runner.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_SETTINGS } from '../../src/lib/settings.ts'
import {
  THEMES,
  appearanceVars,
  blendAccents,
  contrast,
  mixHex,
  readableOn,
  resolveAppearance,
  sceneBase,
} from '../../src/lib/appearance.ts'

const base = { ...DEFAULT_SETTINGS }

describe('colour maths', () => {
  it('matches known WCAG ratios', () => {
    assert.ok(Math.abs(contrast('#000000', '#ffffff') - 21) < 0.5)
    assert.ok(Math.abs(contrast('#777777', '#777777') - 1) < 1e-5)
  })

  it('mixes linearly between endpoints', () => {
    assert.equal(mixHex('#000000', '#ffffff', 0), '#000000')
    assert.equal(mixHex('#000000', '#ffffff', 1), '#ffffff')
    assert.equal(mixHex('#000000', '#ffffff', 0.5), '#808080')
  })

  it('chooses readable ink for light and dark backgrounds', () => {
    assert.ok(contrast(readableOn('#ffffff'), '#ffffff') > 7)
    assert.ok(contrast(readableOn('#101010'), '#101010') > 7)
  })
})

describe('every shipped theme is readable out of the box', () => {
  for (const id of ['liquid', 'porcelain', 'ember'] as const) {
    it(`${id}: body and hint text pass AA`, () => {
      const r = resolveAppearance({ ...base, theme: id })
      assert.ok(r.bodyContrast >= 7, `${id} bodyContrast ${r.bodyContrast}`)
      assert.ok(r.hintContrast >= 4.5, `${id} hintContrast ${r.hintContrast}`)
    })
  }
})

describe('custom colours', () => {
  it('derives readable ink from a custom background when no text colour is set', () => {
    const r = resolveAppearance({ ...base, bgColor: '#101820' })
    assert.ok(r.bodyContrast > 7)
  })

  it('visibility lowers contrast monotonically and is clamped', () => {
    const full = resolveAppearance({ ...base, textVisibility: 1 }).hintContrast
    const half = resolveAppearance({ ...base, textVisibility: 0.5 }).hintContrast
    const below = resolveAppearance({ ...base, textVisibility: 0 }).hintContrast
    assert.ok(half < full)
    assert.ok(Math.abs(below - half) < 1e-5)
  })

  it('emits the tokens the stylesheets read', () => {
    const r = resolveAppearance({ ...base, theme: 'porcelain', bgColor: '#c0d0c8', textColor: '#112211' })
    const vars = appearanceVars(r, { ...base, theme: 'porcelain', bgColor: '#c0d0c8', textColor: '#112211' })
    for (const key of ['--ink-1', '--ink-3', '--text-1', '--board-1', '--porcelain-0', '--accent']) {
      assert.match(vars[key], /^#|^rgb|^\d/, `${key}: ${vars[key]}`)
    }
  })

  it('the renderer scene follows the user background', () => {
    const r = resolveAppearance({ ...base, bgColor: '#ff0000' })
    assert.ok(Math.abs(sceneBase(r)[0] - 1) < 1e-5)
    assert.deepEqual(sceneBase(resolveAppearance(base)), THEMES.liquid.base)
  })
})

describe('artwork accents', () => {
  it('light themes take less of the cover than dark ones', () => {
    const red: [number, number, number] = [1, 0, 0]
    const art = { a: red, b: red, c: red }
    const lightShift = blendAccents(THEMES.liquid, art).a[0] - THEMES.liquid.accents.a[0]
    const darkShift = blendAccents(THEMES.ember, art).a[0] - THEMES.ember.accents.a[0]
    const lightShare = lightShift / (1 - THEMES.liquid.accents.a[0])
    const darkShare = darkShift / (1 - THEMES.ember.accents.a[0])
    assert.ok(lightShare < darkShare)
    assert.equal(blendAccents(THEMES.liquid, null), THEMES.liquid.accents)
  })
})

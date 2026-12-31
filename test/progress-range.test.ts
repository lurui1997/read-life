import { describe, expect, it } from 'vitest'
import { normalizeProgress } from '../src/shared/progress'

describe('normalizeProgress', () => {
  it('treats progress outside 0 to 100 as unknown', () => {
    expect(normalizeProgress(150, false)).toBeNull()
    expect(normalizeProgress(-3, false)).toBeNull()
    expect(normalizeProgress(Number.NaN, false)).toBeNull()
    expect(normalizeProgress(Number.POSITIVE_INFINITY, false)).toBeNull()
  })

  it('keeps valid progress and finished books', () => {
    expect(normalizeProgress(0, false)).toBe(0)
    expect(normalizeProgress(42, false)).toBe(42)
    expect(normalizeProgress(100, false)).toBe(100)
    expect(normalizeProgress(null, false)).toBeNull()
    expect(normalizeProgress(150, true)).toBe(100)
  })
})

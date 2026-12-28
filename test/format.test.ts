import { describe, expect, it } from 'vitest'
import { formatDuration, formatProgress } from '../src/web/format'

describe('formatDuration', () => {
  it('keeps normal durations and hides negative or non-finite values', () => {
    expect(formatDuration(null)).toBe('未同步')
    expect(formatDuration(3661)).toBe('1 小时 1 分钟')
    expect(formatDuration(-90)).toBe('—')
    expect(formatDuration(Number.NaN)).toBe('—')
    expect(formatDuration(Number.POSITIVE_INFINITY)).toBe('—')
  })
})

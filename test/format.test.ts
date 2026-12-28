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

describe('formatProgress', () => {
  it('keeps normal progress and hides values outside 0 to 100', () => {
    expect(formatProgress(null)).toBe('未同步')
    expect(formatProgress(40)).toBe('40%')
    expect(formatProgress(100)).toBe('已读完')
    expect(formatProgress(-5)).toBe('—')
    expect(formatProgress(150)).toBe('—')
    expect(formatProgress(Number.NaN)).toBe('—')
  })
})

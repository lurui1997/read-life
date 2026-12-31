import { describe, expect, it } from 'vitest'
import { reviewYears, unixCalendarYear } from '../src/shared/review'

describe('unixCalendarYear', () => {
  it('returns null for finite timestamps outside the supported Date range', () => {
    expect(unixCalendarYear(1e15)).toBeNull()
    expect(unixCalendarYear(8.64e12 + 1)).toBeNull()
  })

  it('keeps valid timestamps and ignores missing or non-positive values', () => {
    expect(unixCalendarYear(1_700_000_000)).toBe(2023)
    expect(unixCalendarYear(null)).toBeNull()
    expect(unixCalendarYear(0)).toBeNull()
  })

  it('builds review years without failing on out-of-range timestamps', () => {
    const years = reviewYears([1e15, 1_700_000_000], new Date('2026-06-01T00:00:00Z'))
    expect(years).toContain(2026)
    expect(years).toContain(2023)
  })
})

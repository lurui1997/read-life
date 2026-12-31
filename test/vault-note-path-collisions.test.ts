import { describe, expect, it } from 'vitest'
import { freshNotePath } from '../src/shared/vault-note'

describe('fresh note path allocation', () => {
  it('uses preferred paths before fallback paths', () => {
    const used = new Set<string>()
    expect(freshNotePath('notes', 'Book', '123', used)).toBe('notes/Book.md')
    expect(freshNotePath('notes', 'Book', '123', used)).toBe('notes/Book 123.md')
    expect(freshNotePath('notes', 'Book', '123', used)).toBe('notes/123.md')
    expect(freshNotePath('notes', 'Book', '123', used)).toBe('notes/Book 123 3.md')
  })

  it('skips fallback paths that are already reserved', () => {
    const used = new Set([
      'notes/Book.md',
      'notes/Book 123.md',
      'notes/123.md',
      'notes/Book 123 4.md',
      'notes/Book 123 5.md',
    ])
    expect(freshNotePath('notes', 'Book', '123', used)).toBe('notes/Book 123 6.md')
    expect(used.has('notes/Book 123 6.md')).toBe(true)
    expect(used.size).toBe(6)
  })

  it('increments the suffix when the initial fallback path is used', () => {
    const used = new Set([
      'notes/Book.md',
      'notes/Book 123.md',
      'notes/Book 123 4.md',
      'notes/123.md',
    ])
    expect(freshNotePath('notes', 'Book', '123', used)).toBe('notes/Book 123 5.md')
  })
})

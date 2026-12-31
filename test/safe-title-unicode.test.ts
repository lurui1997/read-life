import { describe, expect, it } from 'vitest'
import { safeTitle } from '../src/shared/vault-note'

describe('safeTitle', () => {
  it('does not split a surrogate pair when truncating long titles', () => {
    const title = 'a'.repeat(79) + '😀' + 'tail'
    const safe = safeTitle(title)
    const last = safe.charCodeAt(safe.length - 1)
    expect(last >= 0xd800 && last <= 0xdbff).toBe(false)
    expect(safe).toBe('a'.repeat(79))
  })

  it('keeps complete emoji that fit within the limit', () => {
    const title = 'a'.repeat(78) + '😀'
    expect(safeTitle(title)).toBe(title)
  })

  it('removes DEL characters from note titles', () => {
    expect(safeTitle('书\u007f名')).toBe('书 名')
  })
})

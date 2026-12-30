import { describe, expect, it } from 'vitest'
import { exportFilename } from '../src/shared/export-highlights'

describe('exportFilename', () => {
  it('removes control characters from exported filenames', () => {
    const name = exportFilename('a\u0000b\u0001c\u007f', 'md')
    expect(name).toBe('a b c 划线.md')
    expect(/[\u0000-\u001f\u007f]/.test(exportFilename('\u0001\u0002', 'csv'))).toBe(false)
  })

  it('falls back to 未命名 when only control characters remain', () => {
    expect(exportFilename('\u0000', 'csv')).toBe('未命名 划线.csv')
  })
})

import { expect, it } from 'vitest'
import { contentDisposition, exportFilename } from '../src/shared/export-highlights'

it('does not split surrogate pairs when truncating export filenames', () => {
  const title = '书'.repeat(79) + '📚' + '结束'
  const filename = exportFilename(title, 'md')
  expect(filename).toBe('书'.repeat(79) + ' 划线.md')
  expect(() => contentDisposition(filename)).not.toThrow()

  const complete = '书'.repeat(78) + '📚'
  expect(exportFilename(complete + '结束', 'csv')).toBe(complete + ' 划线.csv')
  expect(exportFilename('书'.repeat(81), 'md')).toBe('书'.repeat(80) + ' 划线.md')
});

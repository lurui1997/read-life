import { expect, it } from 'vitest'
import { frontmatterBookId } from '../src/shared/vault-note'

it('reads book identifiers from frontmatter with or without a leading BOM', () => {
  for (const ending of ['\n', '\r\n']) {
    const note = ['---', 'bookId: "695233"', '---', '', '# Book'].join(ending)
    expect(frontmatterBookId(note)).toBe('695233')
    expect(frontmatterBookId('\uFEFF' + note)).toBe('695233')
    expect(frontmatterBookId('text\n' + note)).toBeNull()
  }
});

import { expect, it } from 'vitest'
import { highlightsToMarkdown } from '../src/shared/export-highlights'
import { renderBookNote } from '../src/shared/vault-note'
import type { BookDetail } from '../src/shared/types'
import type { VaultBook } from '../src/shared/vault-sync'

it('quotes each line of highlights using LF, CRLF, or CR', () => {
  const make = (markText: string): BookDetail => ({
    bookId: '1', title: 'Book', author: 'Author', cover: '', onShelf: true,
    progress: 0, readingTimeSeconds: null, finishReading: false, highlightCount: 1, wereadUrl: '',
    chapters: [{ chapterUid: 1, chapterIdx: 1, title: 'Chapter',
      highlights: [{ bookmarkId: 'a', markText, range: null }] }],
  })
  const expected = make('first\n\nsecond')
  for (const ending of ['\n', '\r\n', '\r']) {
    const input = make(['first', '', 'second'].join(ending))
    expect(highlightsToMarkdown(input)).toBe(highlightsToMarkdown(expected))
    expect(renderBookNote(input as unknown as VaultBook, [])).toBe(
      renderBookNote(expected as unknown as VaultBook, []),
    )
    expect(highlightsToMarkdown(input)).toContain('> first\n> \n> second')
  }
});

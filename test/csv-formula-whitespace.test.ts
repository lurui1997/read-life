import { describe, expect, it } from 'vitest'
import { highlightsToCsv } from '../src/shared/export-highlights'
import type { BookDetail } from '../src/shared/types'

function csvFor(markText: string): string {
  const book: BookDetail = {
    bookId: '1',
    title: '窗边',
    author: '某人',
    cover: '',
    onShelf: true,
    progress: 40,
    readingTimeSeconds: 10,
    finishReading: false,
    highlightCount: 1,
    wereadUrl: 'https://weread.qq.com/web/reader/1',
    chapters: [{ chapterUid: 1, chapterIdx: 1, title: '昼', highlights: [{ bookmarkId: 'a', markText, range: null }] }],
  }
  return highlightsToCsv(book)
}

describe('CSV formula guard', () => {
  it('prefixes formula starters hidden behind leading spaces', () => {
    expect(csvFor('  =1+1')).toContain("'  =1+1")
    expect(csvFor(' +cmd')).toContain("' +cmd")
  })

  it('leaves ordinary highlights unchanged', () => {
    expect(csvFor('他说留下')).toContain('他说留下')
    expect(csvFor('他说留下')).not.toContain("'他说留下")
  })
})

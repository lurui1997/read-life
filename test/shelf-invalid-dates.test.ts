import { expect, it } from 'vitest'
import { groupBooks } from '../src/server/shelf'
import type { BookSummary } from '../src/shared/types'

function book(bookId: string, readUpdateTime: number | null): BookSummary {
  return {
    bookId, title: bookId, author: '', cover: '', readUpdateTime,
    progress: null, readingTimeSeconds: null, finishReading: false,
    highlightCount: 0, category: null, newRating: null, ratingLabel: null,
  }
}

it('puts invalid reading timestamps in the unknown year group', () => {
  const valid = book('valid', Date.UTC(2026, 5, 15) / 1000)
  const groups = groupBooks([
    book('c', Number.POSITIVE_INFINITY),
    valid,
    book('b', 1e20),
    book('a', Number.NaN),
    book('d', null),
  ]).groups
  expect(groups).toEqual([
    { year: '2026', books: [valid] },
    { year: '未知', books: [
      book('a', Number.NaN), book('b', 1e20),
      book('c', Number.POSITIVE_INFINITY), book('d', null),
    ] },
  ])
})

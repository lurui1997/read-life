import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { BookSummary } from '../src/shared/types'
import { BookCard } from '../src/web/BookCard'

function book(bookId = '695233'): BookSummary {
  return {
    bookId,
    title: '窗边',
    author: '某人',
    cover: '',
    readUpdateTime: null,
    progress: 10,
    readingTimeSeconds: null,
    finishReading: false,
    highlightCount: 2,
    category: '文学-小说',
    newRating: null,
    ratingLabel: null,
  }
}

function anchors(html: string) {
  return [...html.matchAll(/<a\b([^>]*)>/g)].map((match) => {
    const attrs = match[1] ?? ''
    const attr = (name: string) => attrs.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ?? null
    return { className: attr('class'), href: attr('href'), target: attr('target'), rel: attr('rel') }
  })
}

describe('书架上的书', () => {
  it('封面和书名在新标签页打开这本书的详情', () => {
    const html = renderToStaticMarkup(createElement(BookCard, { book: book('a/b 书') }))
    const detail = anchors(html).filter((link) => link.className !== 'card-external')
    expect(detail).toEqual([
      { className: 'card-cover', href: '/book/a%2Fb%20%E4%B9%A6', target: '_blank', rel: 'noopener noreferrer' },
      { className: null, href: '/book/a%2Fb%20%E4%B9%A6', target: '_blank', rel: 'noopener noreferrer' },
    ])
  })

  it('分享书架的书仍指向分享详情，并在新标签页打开', () => {
    const html = renderToStaticMarkup(createElement(BookCard, {
      book: book(),
      href: '/s/tok/book/695233',
      externalHref: '/api/public/shelves/tok/books/695233/weread-redirect',
    }))
    const links = anchors(html)
    const detail = links.filter((link) => link.className !== 'card-external')
    expect(detail.map((link) => link.href)).toEqual(['/s/tok/book/695233', '/s/tok/book/695233'])
    expect(detail.every((link) => link.target === '_blank' && link.rel === 'noopener noreferrer')).toBe(true)
    expect(links.find((link) => link.className === 'card-external')).toMatchObject({
      href: '/api/public/shelves/tok/books/695233/weread-redirect',
      target: '_blank',
    })
  })
})

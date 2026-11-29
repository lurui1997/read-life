import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Encounter } from '../src/shared/encounter'
import { highlightClipboardText } from '../src/web/CopyHighlightButton'
import { EncounterList } from '../src/web/EncounterPage'

const quote = '你在一个并不优越的起点上，谁又有资格说你不成功？'

function encounter(patch: Partial<Encounter> = {}): Encounter {
  return {
    bookmarkId: 'h1',
    bookId: 'book/1',
    title: '逆流而上：刘媛媛的成长课',
    chapterUid: 3,
    markText: quote,
    ...patch,
  }
}

describe('划线复制', () => {
  it('复制原文和书名，中间空一行，书名用书名号包起来', () => {
    expect(highlightClipboardText(quote, '逆流而上：刘媛媛的成长课')).toBe(
      `${quote}\n\n——《逆流而上：刘媛媛的成长课》`,
    )
  })

  it('多行原文保持原样，空书名用未命名', () => {
    expect(highlightClipboardText(' 第一行\r\n第二行\n', '  ')).toBe('第一行\n第二行\n\n——《未命名》')
  })

  it('书名本身已有书名号时不再套一层', () => {
    expect(highlightClipboardText(quote, ' 《逆流而上：刘媛媛的成长课》 ')).toBe(
      `${quote}\n\n——《逆流而上：刘媛媛的成长课》`,
    )
  })

  it('划线条目上有复制，去这一章仍打开这一条', () => {
    const html = renderToStaticMarkup(createElement(EncounterList, { lines: [encounter()] }))
    expect(html).toContain('>复制<')
    expect(html).toContain(quote)
    expect(html).toContain('逆流而上：刘媛媛的成长课')
    expect(html).toContain('href="/book/book%2F1#h=h1"')
    expect(html).toContain('target="_blank"')
    expect(html).toContain('rel="noreferrer"')
    expect(html).toContain('>去这一章<')
  })

  it('分享页的去这一章仍指向分享详情', () => {
    const html = renderToStaticMarkup(createElement(EncounterList, { lines: [encounter()], shareToken: 'tok' }))
    expect(html).toContain('href="/s/tok/book/book%2F1#h=h1"')
    expect(html).toContain('>复制<')
  })
})

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Encounter } from '../src/shared/encounter'
import { EncounterSections, encounterEmptyCopy, type SectionPage } from '../src/web/EncounterPage'

function encounter(patch: Partial<Encounter> = {}): Encounter {
  return {
    bookmarkId: 'mark',
    bookId: 'book',
    title: '男生小说甲',
    chapterUid: 2,
    markText: '他把窗打开，夜里的风就这样进来了。',
    ...patch,
  }
}

function page(lines: Encounter[], total = lines.length): SectionPage {
  return { encounters: lines, total, loading: false, error: '' }
}

describe('分类和分组展开后的划线', () => {
  it('列出这一栏的全部划线，条数和标题一致，半句也不再显示成空', () => {
    const lines = [
      encounter({ bookmarkId: 'whole', markText: '他把窗打开，夜里的风就这样进来了。', title: '甲' }),
      encounter({ bookmarkId: 'fragment', markText: '但是这句接上文。', title: '甲' }),
      encounter({ bookmarkId: 'short', markText: '好。', title: '乙' }),
      encounter({ bookmarkId: 'open', markText: '他把窗打开，夜里的风进来', title: '' }),
    ]
    const html = renderToStaticMarkup(createElement(EncounterSections, {
      sections: [{ key: '男生小说', label: '男生小说', bookCount: 2, lineCount: 4 }],
      open: ['男生小说'],
      pages: { 男生小说: page(lines) },
      onToggle: () => {},
      onMore: () => {},
    }))
    expect(html).toContain('2 本 · 4 条')
    for (const line of lines) expect(html).toContain(line.markText)
    expect(html).not.toContain('单独成句')
    expect(html).toContain('去这一章')
    expect(html).toContain('复制')
    expect(html).toContain('target="_blank"')
    expect(html).toContain('未命名')
    expect(html).toContain('/book/book#h=fragment')
  })

  it('还没翻完时说明剩余条数，空栏不再提单独成句', () => {
    const html = renderToStaticMarkup(createElement(EncounterSections, {
      sections: [
        { key: '男生小说', label: '男生小说', bookCount: 3, lineCount: 46 },
        { key: '艺术', label: '艺术', bookCount: 0, lineCount: 0 },
      ],
      open: ['男生小说', '艺术'],
      pages: {
        男生小说: page([encounter()], 46),
        艺术: page([]),
      },
      onToggle: () => {},
      onMore: () => {},
    }))
    expect(html).toContain('3 本 · 46 条')
    expect(html).toContain('还有 45 条')
    expect(html).toContain('这里还没有划线。')
    expect(html).not.toContain('单独成句')
    expect(html).not.toContain('重新随机')
  })

  it('随机视图仍说明没有单独成句的划线，分类和分组只说明没有划线', () => {
    expect(encounterEmptyCopy('all', 'flat')).toBe('还没有可以单独成句的划线。')
    expect(encounterEmptyCopy('reading', 'flat')).toBe('进行中的书里，还没有可以单独成句的划线。')
    expect(encounterEmptyCopy('finished', 'category')).toBe('已读完的书里，还没有划线。')
    expect(encounterEmptyCopy('all', 'group')).toBe('还没有划线。')
  })
})

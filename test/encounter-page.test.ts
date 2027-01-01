import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Encounter } from '../src/shared/encounter'
import { EncounterPage, EncounterSections, encounterEmptyCopy, type SectionPage } from '../src/web/EncounterPage'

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
      sections: [{ key: '男生小说', label: '男生小说', bookCount: 2, lineCount: 4, subs: [] }],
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
        { key: '男生小说', label: '男生小说', bookCount: 3, lineCount: 46, subs: [] },
        { key: '艺术', label: '艺术', bookCount: 0, lineCount: 0, subs: [] },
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

  it('展开分类后可以按二级分类筛选，没有二级分类时不出现芯片', () => {
    const money = {
      key: '经济理财',
      label: '经济理财',
      bookCount: 4,
      lineCount: 9,
      subs: [
        { label: '财经', bookCount: 1, lineCount: 3 },
        { label: '管理', bookCount: 1, lineCount: 2 },
        { label: '理财', bookCount: 1, lineCount: 2 },
        { label: '商业', bookCount: 1, lineCount: 2 },
      ],
    }
    const history = { key: '历史', label: '历史', bookCount: 1, lineCount: 1, subs: [] }
    const filtered = renderToStaticMarkup(createElement(EncounterSections, {
      sections: [money, history],
      open: ['经济理财', '历史'],
      pages: {
        经济理财: page([encounter({ bookmarkId: 'finance', markText: '他把窗打开，夜里的风就这样进来了。' })], 3),
        历史: page([encounter({ bookmarkId: 'past', title: '史', markText: '他把地图折好，决定明天再出发。' })]),
      },
      subs: { 经济理财: '财经' },
      onToggle: () => {},
      onMore: () => {},
      onSub: () => {},
    }))
    expect(filtered).toContain('经济理财的二级分类')
    expect(filtered).not.toContain('历史的二级分类')
    for (const label of ['全部', '财经', '管理', '理财', '商业']) expect(filtered).toContain(label)
    expect(filtered).toContain('filter-chip active')
    expect(filtered).toContain('aria-pressed="true"')
    expect(filtered).toContain('1 本 · 3 条')
    expect(filtered).not.toContain('4 本 · 9 条')
    expect(filtered).toContain('还有 2 条')
    expect(filtered).toContain('去这一章')
    expect(filtered).toContain('复制')
    expect(filtered).toContain('他把窗打开，夜里的风就这样进来了。')

    const collapsed = renderToStaticMarkup(createElement(EncounterSections, {
      sections: [money],
      open: [],
      pages: {},
      subs: { 经济理财: '财经' },
      onToggle: () => {},
      onMore: () => {},
    }))
    expect(collapsed).toContain('4 本 · 9 条')
    expect(collapsed).not.toContain('filter-chip')
    expect(collapsed).not.toContain('二级分类')
  })

  it('分类可以改成随机抽出，完整列表、复制和去这一章都还在', () => {
    const fragment = '但是这句接上文。'
    const whole = '他把窗打开，夜里的风就这样进来了。'
    const sampled = '她把信收回抽屉，没有再提起这件事。'
    const historyLine = '他把地图折好，决定明天再出发。'
    const base = {
      sections: [
        {
          key: '经济理财',
          label: '经济理财',
          bookCount: 2,
          lineCount: 2,
          subs: [{ label: '财经', bookCount: 1, lineCount: 2 }],
        },
        { key: '历史', label: '历史', bookCount: 1, lineCount: 1, subs: [] },
      ],
      open: ['经济理财', '历史'],
      pages: {
        经济理财: page([
          encounter({ bookmarkId: 'whole', markText: whole }),
          encounter({ bookmarkId: 'fragment', markText: fragment }),
        ]),
        历史: page([encounter({ bookmarkId: 'past', title: '史', markText: historyLine })]),
      },
      subs: { 经济理财: '财经' },
      onToggle: () => {},
      onMore: () => {},
      onSub: () => {},
      onSample: () => {},
    }
    const listed = renderToStaticMarkup(createElement(EncounterSections, base))
    expect(listed).toContain('随机看看')
    expect(listed).toContain('财经')
    expect(listed).toContain(whole)
    expect(listed).toContain(fragment)
    expect(listed).toContain('去这一章')
    expect(listed).toContain('复制')
    expect(listed).not.toContain('重新随机')
    expect(listed).not.toContain('看全部')

    const sampling = renderToStaticMarkup(createElement(EncounterSections, {
      ...base,
      sample: { key: '经济理财', lines: [encounter({ bookmarkId: 'drawn', markText: sampled, title: '富爸爸' })], error: '', sub: '财经' },
      sampleTools: createElement('button', { type: 'button' }, '重新随机'),
    }))
    expect(sampling).toContain(sampled)
    expect(sampling).toContain('富爸爸')
    expect(sampling).toContain('重新随机')
    expect(sampling).toContain('看全部')
    expect(sampling).toContain('去这一章')
    expect(sampling).toContain('复制')
    expect(sampling).toContain(historyLine)
    expect(sampling).not.toContain(fragment)

    const empty = renderToStaticMarkup(createElement(EncounterSections, {
      ...base,
      open: ['经济理财'],
      sample: { key: '经济理财', lines: [], error: '', sub: '财经' },
    }))
    expect(empty).toContain('财经里，还没有划线。')
    expect(empty).not.toContain(fragment)

    const lengthEmpty = renderToStaticMarkup(createElement(EncounterSections, {
      ...base,
      open: ['经济理财'],
      sample: { key: '经济理财', lines: [], error: '', sub: '财经', length: 'only-long' },
    }))
    expect(lengthEmpty).toContain('财经里，没有 200 字以上的划线。')
    expect(lengthEmpty).not.toContain('财经里，还没有划线。')

    const loading = renderToStaticMarkup(createElement(EncounterSections, {
      ...base,
      open: ['经济理财'],
      sample: { key: '经济理财', lines: null, error: '', sub: '全部' },
    }))
    expect(loading).toContain('正在抽出…')
    expect(loading).not.toContain(fragment)

    const grouped = renderToStaticMarkup(createElement(EncounterSections, {
      sections: [{ key: '枕边', label: '枕边', bookCount: 1, lineCount: 1, subs: [] }],
      open: ['枕边'],
      pages: { 枕边: page([encounter()]) },
      onToggle: () => {},
      onMore: () => {},
    }))
    expect(grouped).not.toContain('随机看看')
    expect(grouped).toContain('去这一章')
    expect(grouped).toContain('复制')
  })

  it('随机、分类和分组都只说明没有划线', () => {
    expect(encounterEmptyCopy('all', 'flat')).toBe('还没有划线。')
    expect(encounterEmptyCopy('reading', 'flat')).toBe('进行中的书里，还没有划线。')
    expect(encounterEmptyCopy('finished', 'flat')).toBe('已读完的书里，还没有划线。')
    expect(encounterEmptyCopy('finished', 'category')).toBe('已读完的书里，还没有划线。')
    expect(encounterEmptyCopy('all', 'group')).toBe('还没有划线。')
  })

  it('长度筛选把随机池抽空时，空状态会提到 200 字', () => {
    expect(encounterEmptyCopy('all', 'flat', 'all')).toBe('还没有划线。')
    expect(encounterEmptyCopy('all', 'flat', 'exclude-long')).toBe('没有短于 200 字的划线。')
    expect(encounterEmptyCopy('reading', 'flat', 'only-long')).toBe('进行中的书里，没有 200 字以上的划线。')
    expect(encounterEmptyCopy('finished', 'flat', 'exclude-long')).toBe('已读完的书里，没有短于 200 字的划线。')
  })

  it('随机工具栏用短标签切换长短，不把筛选规则写成按钮名', () => {
    const html = renderToStaticMarkup(createElement(EncounterPage, { libraryVersion: 0 }))
    expect(html).toContain('划线长短')
    expect(html).toContain('全部')
    expect(html).toContain('短些')
    expect(html).toContain('长些')
    expect(html).toContain('去掉 200 字以上')
    expect(html).toContain('只看 200 字以上')
    expect(html).not.toContain('过滤 200 字以上')
    expect(html).toContain('重新随机')
  })
})

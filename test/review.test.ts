import { describe, expect, it } from 'vitest'
import {
  addExtraSentence,
  calendarYear,
  composeReviewArticle,
  cyclePrimary,
  defaultPicks,
  quotesFromPicks,
  reviewCopies,
  scopeReview,
  selectDraftQuotes,
  shortenReview,
  unixCalendarYear,
  YEAR_RULE,
  type ReviewLine,
  type ReviewThemeGroup,
} from '../src/shared/review'

const sentence = '他把窗打开，夜里的风就这样进来了。'

function sized(length: number): string {
  return `${'夜'.repeat(length - 1)}。`
}

function line(patch: Partial<ReviewLine> & Pick<ReviewLine, 'bookmarkId' | 'bookId' | 'markText'>): ReviewLine {
  return {
    title: '窗边',
    author: '作者',
    category: '文学-小说',
    chapterUid: 1,
    chapterIdx: 1,
    readUpdateTime: Math.floor(Date.parse('2026-06-15T04:00:00Z') / 1000),
    ...patch,
  }
}

describe('年度范围', () => {
  it('公历年按上海时区计算，跨日界时不跟 UTC 走', () => {
    expect(calendarYear(new Date('2025-12-31T15:59:59Z'))).toBe(2025)
    expect(calendarYear(new Date('2025-12-31T16:00:00Z'))).toBe(2026)
    expect(calendarYear(new Date('2025-12-31T16:30:00Z'))).toBe(2026)
    expect(unixCalendarYear(Math.floor(Date.parse('2025-12-31T15:59:59Z') / 1000))).toBe(2025)
    expect(unixCalendarYear(Math.floor(Date.parse('2025-12-31T16:00:00Z') / 1000))).toBe(2026)
    expect(unixCalendarYear(null)).toBeNull()
    expect(unixCalendarYear(0)).toBeNull()
    expect(unixCalendarYear(-1)).toBeNull()
  })

  it('只留下阅读时间落在这一年的书，没有时间或别的年份不进范围', () => {
    const best = sized(36)
    const lines = [
      line({ bookmarkId: 'this-year', bookId: 'a', markText: best }),
      line({
        bookmarkId: 'last-year',
        bookId: 'b',
        title: '旧年',
        markText: best,
        readUpdateTime: Math.floor(Date.parse('2025-12-31T15:59:59Z') / 1000),
      }),
      line({
        bookmarkId: 'new-year',
        bookId: 'c',
        title: '元旦',
        markText: best,
        readUpdateTime: Math.floor(Date.parse('2025-12-31T16:00:00Z') / 1000),
      }),
      line({ bookmarkId: 'no-time', bookId: 'd', title: '无时间', markText: best, readUpdateTime: null }),
      line({ bookmarkId: 'zero-time', bookId: 'e', title: '零时间', markText: best, readUpdateTime: 0 }),
    ]
    const scoped = scopeReview(lines, 2026)
    const ids = scoped.themes.flatMap((theme) => theme.books.map((book) => book.bookId))
    expect(ids).toEqual(['a', 'c'])
    expect(JSON.stringify(scoped)).not.toContain('旧年')
    expect(JSON.stringify(scoped)).not.toContain('无时间')
    expect(YEAR_RULE).toContain('上海')
    expect(YEAR_RULE).toContain('没有')
  })

  it('今年读过但没有能单独成句的划线，记入未入选，不占一句', () => {
    const scoped = scopeReview([
      line({ bookmarkId: 'short', bookId: 'a', markText: '好。' }),
      line({ bookmarkId: 'kept', bookId: 'b', markText: sized(36) }),
    ], 2026)
    expect(scoped.withoutSentence).toBe(1)
    expect(scoped.themes.flatMap((theme) => theme.books.map((book) => book.bookId))).toEqual(['b'])
  })
})

describe('每本书一句', () => {
  it('默认建议能单独成句、长度最接近 36 字的那句，半句和承接句不进候选', () => {
    const lines = [
      line({ bookmarkId: 'short', bookId: 'a', markText: sized(12), chapterIdx: 1 }),
      line({ bookmarkId: 'best', bookId: 'a', markText: sized(36), chapterIdx: 9 }),
      line({ bookmarkId: 'long', bookId: 'a', markText: sized(70), chapterIdx: 2 }),
      line({ bookmarkId: 'fragment', bookId: 'a', markText: '他把窗打开，夜里的风进来' }),
      line({ bookmarkId: 'connective', bookId: 'a', markText: `但是${'夜'.repeat(20)}。` }),
      line({ bookmarkId: 'other', bookId: 'b', title: '另一本', markText: sentence, category: '历史-中国' }),
    ]
    const scoped = scopeReview(lines, 2026)
    const book = scoped.themes.flatMap((theme) => theme.books).find((item) => item.bookId === 'a')
    expect(book?.candidates[0]?.bookmarkId).toBe('best')
    expect(book?.candidates.map((item) => item.bookmarkId)).toEqual(['best', 'short', 'long'])
    expect(defaultPicks(scoped.themes)).toEqual({ a: ['best'], b: ['other'] })
  })

  it('一样长时先取更靠前的章节，再按划线编号', () => {
    const text = sized(36)
    const scoped = scopeReview([
      line({ bookmarkId: 'b', bookId: 'a', markText: text, chapterIdx: 2 }),
      line({ bookmarkId: 'z', bookId: 'a', markText: text, chapterIdx: 1 }),
      line({ bookmarkId: 'a', bookId: 'a', markText: text, chapterIdx: 1 }),
    ], 2026)
    const book = scoped.themes[0]?.books[0]
    expect(book?.candidates.map((item) => item.bookmarkId)).toEqual(['a', 'z', 'b'])
  })

  it('换一句沿候选顺序循环，再加一句才允许同一本书出现第二次', () => {
    const candidates = [{ bookmarkId: 'best' }, { bookmarkId: 'next' }, { bookmarkId: 'last' }]
    expect(cyclePrimary(candidates, ['best'])).toEqual(['next'])
    expect(cyclePrimary(candidates, ['last'])).toEqual(['best'])
    expect(cyclePrimary(candidates, ['best', 'next'])).toEqual(['last', 'next'])
    expect(addExtraSentence(candidates, ['best'])).toEqual(['best', 'next'])
    expect(addExtraSentence(candidates, ['best', 'next', 'last'])).toEqual(['best', 'next', 'last'])
    expect(selectDraftQuotes([
      { bookId: 'a', bookmarkId: 'best' },
      { bookId: 'a', bookmarkId: 'next' },
      { bookId: 'b', bookmarkId: 'other' },
    ]).map((item) => item.bookmarkId)).toEqual(['best', 'other'])
    expect(selectDraftQuotes([
      { bookId: 'a', bookmarkId: 'best' },
      { bookId: 'a', bookmarkId: 'next', extra: true },
    ]).map((item) => item.bookmarkId)).toEqual(['best', 'next'])
  })

  it('按微信读书分类的大类分组', () => {
    const scoped = scopeReview([
      line({ bookmarkId: '1', bookId: 'a', markText: sized(36), category: '文学-小说' }),
      line({ bookmarkId: '2', bookId: 'b', title: '散文', markText: sized(36), category: '文学-散文' }),
      line({ bookmarkId: '3', bookId: 'c', title: '史', markText: sized(36), category: '历史-中国' }),
      line({ bookmarkId: '4', bookId: 'd', title: '空', markText: sized(36), category: '  ' }),
    ], 2026)
    expect(scoped.themes.map((theme) => [theme.label, theme.books.length])).toEqual([
      ['文学', 2],
      ['历史', 1],
      ['未分类', 1],
    ])
  })
})

describe('回顾文复制格式', () => {
  const first = { markText: sentence, title: '窗边' }
  const second = { markText: '海面忽然静了下来，灯塔却还亮着。', title: '灯塔' }

  it('评语在前，每句引文后空一行再写书名，已有书名号不再套一层', () => {
    expect(composeReviewArticle('今年我把步子放慢。', [first, { ...second, title: ' 《灯塔》 ' }])).toBe(
      [
        '今年我把步子放慢。',
        `${sentence}\n\n——《窗边》`,
        '海面忽然静了下来，灯塔却还亮着。\n\n——《灯塔》',
      ].join('\n\n'),
    )
    expect(composeReviewArticle('  ', [{ markText: `  ${sentence}\r\n`, title: '   ' }])).toBe(
      `${sentence}\n\n——《未命名》`,
    )
  })

  it('全文用当前草稿，短摘只留评语和第一条引文', () => {
    const commentary = '字'.repeat(100)
    const copies = reviewCopies(commentary, [first, second], '我改过的正文。\n\n一句。\n\n——《窗边》')
    expect(copies.full).toBe('我改过的正文。\n\n一句。\n\n——《窗边》')
    expect(copies.short.startsWith(`${'字'.repeat(80)}…`)).toBe(true)
    expect(copies.short).toContain('——《窗边》')
    expect(copies.short).not.toContain('灯塔')
    expect(shortenReview('', [first, second])).toBe(`${sentence}\n\n——《窗边》`)
  })
})

describe('页面上的选择', () => {
  function themes(): ReviewThemeGroup[] {
    return [{
      key: '文学',
      label: '文学',
      books: [{
        bookId: 'a',
        title: '窗边',
        author: '作者',
        theme: '文学',
        readUpdateTime: 1,
        candidates: [
          { bookmarkId: 'best', chapterUid: 1, markText: sized(36) },
          { bookmarkId: 'next', chapterUid: 2, markText: sentence },
        ],
      }],
    }]
  }

  it('当前主题只拿出选中的句子，额外一句才带上', () => {
    const picked = quotesFromPicks(themes(), '文学', { a: ['best'] }, [])
    expect(picked).toHaveLength(1)
    expect(picked[0]?.bookmarkId).toBe('best')
    const added = quotesFromPicks(themes(), '文学', { a: ['next', 'best'] }, [])
    expect(added.map((item) => item.bookmarkId)).toEqual(['next', 'best'])
    expect(added[1]?.extra).toBe(true)
    expect(quotesFromPicks(themes(), '文学', { a: ['best'] }, ['a'])).toEqual([])
  })
})

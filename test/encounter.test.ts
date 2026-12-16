import { describe, expect, it } from 'vitest'
import { aggregateEncounters, categoryPool, inReadingScope, isForgotten, isStandaloneSentence, pageSectionHighlights, pickEncounters, readingScope, sectionPageMax, type EncounterCandidate, type SectionLine } from '../src/shared/encounter'

const now = new Date(2026, 8, 28, 12)

function line(patch: Partial<EncounterCandidate> & Pick<EncounterCandidate, 'bookmarkId' | 'markText'>): EncounterCandidate {
  return {
    bookId: 'book',
    title: '旧书',
    chapterUid: 3,
    readUpdateTime: Math.floor(new Date(2024, 0, 1).getTime() / 1000),
    ...patch,
  }
}

describe('还能独立读的划线', () => {
  it('收下完整的一句，放下半句、承接词和长段', () => {
    expect(isStandaloneSentence('他把窗打开，夜里的风就这样进来了。')).toBe(true)
    expect(isStandaloneSentence('「海面忽然静了下来，灯塔还亮着。」')).toBe(true)
    expect(isStandaloneSentence('The sea went quiet before anyone noticed.')).toBe(true)
    expect(isStandaloneSentence('有人说道："银行的信誉以父传子，财富由此有了自己的风格。')).toBe(false)
    expect(isStandaloneSentence('他把窗打开，夜里的风进来')).toBe(false)
    expect(isStandaloneSentence('但是夜里的风就这样进来了。')).toBe(false)
    expect(isStandaloneSentence('他把窗打开。夜里的风进来了。')).toBe(false)
    expect(isStandaloneSentence('他把窗打开，夜里的风就这样……进来了。')).toBe(false)
    expect(isStandaloneSentence('好。')).toBe(false)
    expect(isStandaloneSentence(`${'很久以前，'.repeat(20)}他还在读书。`)).toBe(false)
  })

  it('每次随机三句，跳过近读的书，重新随机时避开上一批', () => {
    const recent = line({
      bookmarkId: 'new',
      bookId: 'recent-book',
      title: '新书',
      markText: '他把灯关掉，房间就这样安静下来。',
      readUpdateTime: Math.floor(new Date(2026, 8, 1).getTime() / 1000),
    })
    const pool = [
      line({ bookmarkId: 'a', markText: '他把窗打开，夜里的风就这样进来了。' }),
      line({ bookmarkId: 'b', markText: '她把信收回抽屉，没有再提起这件事。' }),
      line({ bookmarkId: 'c', markText: '海面忽然静了下来，灯塔却还亮着。' }),
      line({ bookmarkId: 'd', markText: '他把地图折好，决定明天再出发。' }),
      recent,
    ]
    expect(isForgotten(recent.readUpdateTime, now)).toBe(false)
    let index = 0
    const random = () => [0, 0, 0][index++] ?? 0
    const first = pickEncounters(pool, now, 3, random)
    expect(first.map((item) => item.bookmarkId)).toEqual(['a', 'b', 'c'])
    const again = pickEncounters(pool, now, 3, () => 0, new Set(first.map((item) => item.bookmarkId)))
    expect(again.map((item) => item.bookmarkId)).toEqual(['d', 'a', 'b'])
  })

  it('没抽过的句子不够时先全部用上，缺的再从上一批补', () => {
    const pool = [
      line({ bookmarkId: 'a', markText: '他把窗打开，夜里的风就这样进来了。' }),
      line({ bookmarkId: 'b', markText: '她把信收回抽屉，没有再提起这件事。' }),
      line({ bookmarkId: 'c', markText: '海面忽然静了下来，灯塔却还亮着。' }),
      line({ bookmarkId: 'd', markText: '他把地图折好，决定明天再出发。' }),
      line({ bookmarkId: 'e', markText: '他把灯关掉，房间就这样安静下来。' }),
    ]
    const again = pickEncounters(pool, now, 4, () => 0.999, new Set(['a', 'b', 'c']))
    const ids = again.map((item) => item.bookmarkId)
    expect(ids).toHaveLength(4)
    expect(ids.filter((id) => id === 'd' || id === 'e').sort()).toEqual(['d', 'e'])
  })

  it('书够的时候一本一句，重新随机换成另一批书', () => {
    const sentence = '他把窗打开，夜里的风就这样进来了。'
    const pool = Array.from({ length: 120 }, (_, index) => line({
      bookmarkId: `mark-${index}`,
      bookId: `book-${index}`,
      title: `书${index}`,
      markText: sentence,
    }))
    const first = pickEncounters(pool, now, 50, Math.random)
    expect(first).toHaveLength(50)
    expect(new Set(first.map((item) => item.bookId)).size).toBe(50)
    const second = pickEncounters(pool, now, 50, Math.random, new Set(first.map((item) => item.bookmarkId)))
    expect(new Set(second.map((item) => item.bookId)).size).toBe(50)
    const seen = new Set(first.map((item) => item.bookId))
    expect(second.every((item) => !seen.has(item.bookId))).toBe(true)
  })

  it('书不够五十本时，先每本一句，再从已有的书补', () => {
    const pool = [
      line({ bookmarkId: 'a1', bookId: 'alpha', markText: '他把窗打开，夜里的风就这样进来了。' }),
      line({ bookmarkId: 'a2', bookId: 'alpha', markText: '她把信收回抽屉，没有再提起这件事。' }),
      line({ bookmarkId: 'b1', bookId: 'beta', markText: '海面忽然静了下来，灯塔却还亮着。' }),
    ]
    const drawn = pickEncounters(pool, now, 3, () => 0)
    expect(drawn.map((item) => item.bookId).sort()).toEqual(['alpha', 'alpha', 'beta'])
    expect(drawn.map((item) => item.bookmarkId).sort()).toEqual(['a1', 'a2', 'b1'])
  })

  it('没有合格的句子时什么都不给', () => {
    expect(pickEncounters([line({ bookmarkId: 'x', markText: '但是这句接上文。' })], now)).toEqual([])
  })

  it('已读完和进行中按进度分开，没开始的书只留在所有书籍', () => {
    expect(readingScope('nope')).toBe('all')
    expect(readingScope('finished')).toBe('finished')
    const finished = { finishReading: true, progress: 40 }
    const doneByProgress = { finishReading: false, progress: 100 }
    const reading = { finishReading: false, progress: 12 }
    const unread = { finishReading: false, progress: 0 }
    const unknown = { finishReading: false, progress: null }
    expect(inReadingScope(finished, 'finished')).toBe(true)
    expect(inReadingScope(doneByProgress, 'finished')).toBe(true)
    expect(inReadingScope(reading, 'finished')).toBe(false)
    expect(inReadingScope(reading, 'reading')).toBe(true)
    expect(inReadingScope(unread, 'reading')).toBe(false)
    expect(inReadingScope(unknown, 'reading')).toBe(false)
    expect(inReadingScope(unread, 'all')).toBe(true)
  })

  it('按分类和分组计数时，展开后的划线与条数一致，半句也留在里面', () => {
    const lines = [
      sectionLine({ bookmarkId: 'a', bookId: 'lit', title: '文', category: '文学-小说', groupNames: ['枕边', '诗'], markText: '他把窗打开，夜里的风就这样进来了。' }),
      sectionLine({ bookmarkId: 'b', bookId: 'lit', title: '文', category: '文学-小说', groupNames: ['枕边', '诗'], markText: '她把信收回抽屉，没有再提起这件事。' }),
      sectionLine({ bookmarkId: 'c', bookId: 'his', title: '史', category: '历史', groupNames: [], markText: '他把地图折好，决定明天再出发。' }),
      sectionLine({ bookmarkId: 'skip', bookId: 'his', title: '史', category: '历史', groupNames: [], markText: '但是这句接上文。' }),
      sectionLine({ bookmarkId: 'fresh', bookId: 'now', title: '新', category: '历史', groupNames: ['枕边'], markText: '他把灯关掉，房间就这样安静下来。' }),
    ]
    expect(isStandaloneSentence('但是这句接上文。')).toBe(false)
    const categories = aggregateEncounters(lines, 'category')
    expect(categories.map((section) => [section.key, section.lineCount, section.bookCount])).toEqual([
      ['历史', 3, 2],
      ['文学', 2, 1],
    ])
    expect(listedIds(lines, 'category', '历史')).toEqual(['c', 'skip', 'fresh'])
    expect(pageSectionHighlights(lines, 'category', '历史', 0, 40).total).toBe(3)
    const groups = aggregateEncounters(lines, 'group')
    expect(Object.fromEntries(groups.map((section) => [section.key, section.lineCount]))).toEqual({
      枕边: 3,
      诗: 2,
      未分组: 2,
    })
    expect(groups.at(-1)?.key).toBe('未分组')
    expect(listedIds(lines, 'group', '枕边')).toEqual(['a', 'b', 'fresh'])
    expect(listedIds(lines, 'group', '未分组')).toEqual(['c', 'skip'])
    expect(groups.find((section) => section.key === '未分组')?.bookCount).toBe(1)
    for (const section of groups) {
      const page = pageSectionHighlights(lines, 'group', section.key, 0, 40)
      expect(page.total).toBe(section.lineCount)
      expect(new Set(page.lines.map((item) => item.bookId)).size).toBe(section.bookCount)
    }
  })

  it('分类里的划线按书名、章节和范围内的位置排，翻页不会丢掉半句', () => {
    const lines = [
      sectionLine({ bookmarkId: 'late', bookId: 'yi', title: '乙书', chapterUid: 1, chapterIdx: 1, range: '1-2', markText: '但是这句接上文。' }),
      sectionLine({ bookmarkId: 'far', bookId: 'jia', title: '甲书', chapterUid: 8, chapterIdx: 2, range: '1-2', markText: '他把地图折好，决定明天再出发。' }),
      sectionLine({ bookmarkId: 'tail', bookId: 'jia', title: '甲书', chapterUid: 3, chapterIdx: 1, range: null, markText: '好。' }),
      sectionLine({ bookmarkId: 'hundred', bookId: 'jia', title: '甲书', chapterUid: 3, chapterIdx: 1, range: '100-110', markText: '他把窗打开，夜里的风进来' }),
      sectionLine({ bookmarkId: 'early', bookId: 'jia', title: '甲书', chapterUid: 3, chapterIdx: 1, range: '20-30', markText: '他把窗打开，夜里的风就这样进来了。' }),
    ]
    const first = pageSectionHighlights(lines, 'category', '未分类', 0, 2)
    const second = pageSectionHighlights(lines, 'category', '未分类', 2, 2)
    const third = pageSectionHighlights(lines, 'category', '未分类', 4, 2)
    expect(first.total).toBe(5)
    expect(first.limit).toBe(2)
    expect([...first.lines, ...second.lines, ...third.lines].map((item) => item.bookmarkId)).toEqual(['early', 'hundred', 'tail', 'far', 'late'])
    expect(pageSectionHighlights(lines, 'category', '未分类', 0, 10_000).limit).toBe(sectionPageMax)
    const many = Array.from({ length: 120 }, (_, index) => sectionLine({
      bookmarkId: `m-${index}`,
      bookId: index < 60 ? 'jia' : 'yi',
      title: index < 60 ? '甲书' : '乙书',
      chapterUid: index,
      chapterIdx: index,
      markText: index % 2 === 0 ? '但是这句接上文。' : '他把窗打开，夜里的风就这样进来了。',
    }))
    const categories = aggregateEncounters(many, 'category')
    expect(categories).toEqual([{ key: '未分类', label: '未分类', bookCount: 2, lineCount: 120, subs: [] }])
    const head = pageSectionHighlights(many, 'category', '未分类', 0, 100)
    const tail = pageSectionHighlights(many, 'category', '未分类', 100, 100)
    const ids = [...head.lines, ...tail.lines].map((item) => item.bookmarkId)
    expect(head.total).toBe(120)
    expect(ids).toHaveLength(120)
    expect(new Set(ids).size).toBe(120)
    expect(tail.lines.some((item) => item.markText === '但是这句接上文。')).toBe(true)
  })

  it('分类可以按书籍的二级分类过滤，分组不受这个筛选影响', () => {
    const lines = [
      sectionLine({ bookmarkId: 'finance-a', bookId: 'rich', title: '富爸爸', category: '经济理财-财经', groupNames: ['枕边'] }),
      sectionLine({ bookmarkId: 'finance-b', bookId: 'rich', title: '富爸爸', category: '经济理财-财经', groupNames: ['枕边'] }),
      sectionLine({ bookmarkId: 'finance-space', bookId: 'yacht', title: '游艇', category: ' 经济理财-财经 ', groupNames: ['枕边'] }),
      sectionLine({ bookmarkId: 'manage', bookId: 'mgmt', title: '管理', category: '经济理财-管理', groupNames: [] }),
      sectionLine({ bookmarkId: 'wealth', bookId: 'wealth', title: '理财', category: '经济理财-理财', groupNames: [] }),
      sectionLine({ bookmarkId: 'plain', bookId: 'plain', title: '总论', category: '经济理财', groupNames: [] }),
      sectionLine({ bookmarkId: 'nested', bookId: 'biz', title: '商业', category: '经济理财-商业-投资', groupNames: [] }),
      sectionLine({ bookmarkId: 'novel', bookId: 'novel', title: '小说', category: '文学-小说', groupNames: ['枕边'] }),
    ]
    const categories = aggregateEncounters(lines, 'category')
    const money = categories.find((section) => section.key === '经济理财')
    expect(money).toMatchObject({ bookCount: 6, lineCount: 7 })
    expect(money?.subs).toEqual([
      { label: '财经', bookCount: 2, lineCount: 3 },
      { label: '管理', bookCount: 1, lineCount: 1 },
      { label: '理财', bookCount: 1, lineCount: 1 },
      { label: '商业-投资', bookCount: 1, lineCount: 1 },
    ].sort((left, right) => left.label.localeCompare(right.label, 'zh-CN')))
    expect(categories.find((section) => section.key === '文学')?.subs).toEqual([
      { label: '小说', bookCount: 1, lineCount: 1 },
    ])
    expect(ids(lines, 'category', '经济理财')).toEqual(['finance-a', 'finance-b', 'finance-space', 'manage', 'nested', 'plain', 'wealth'])
    expect(ids(lines, 'category', '经济理财', '全部')).toEqual(ids(lines, 'category', '经济理财'))
    expect(ids(lines, 'category', '经济理财', '财经')).toEqual(['finance-a', 'finance-b', 'finance-space'])
    expect(ids(lines, 'category', '经济理财', '理财')).toEqual(['wealth'])
    expect(ids(lines, 'category', '经济理财', '商业')).toEqual([])
    expect(ids(lines, 'category', '经济理财', '商业-投资')).toEqual(['nested'])
    const finance = pageSectionHighlights(lines, 'category', '经济理财', 0, 2, '财经')
    const financeRest = pageSectionHighlights(lines, 'category', '经济理财', 2, 2, '财经')
    expect(finance.total).toBe(3)
    expect([...finance.lines, ...financeRest.lines].map((item) => item.bookmarkId)).toEqual(['finance-a', 'finance-b', 'finance-space'])
    const groups = aggregateEncounters(lines, 'group')
    expect(groups.every((section) => section.subs.length === 0)).toBe(true)
    expect(ids(lines, 'group', '枕边', '财经')).toEqual(['finance-a', 'finance-b', 'finance-space', 'novel'])
  })

  it('随机池可以收在一级分类和已选的二级分类里，半句仍不进随机', () => {
    const sentence = '他把窗打开，夜里的风就这样进来了。'
    const another = '她把信收回抽屉，没有再提起这件事。'
    const third = '他把地图折好，决定明天再出发。'
    const rows = [
      categorized({ bookmarkId: 'fin-a', bookId: 'rich', markText: sentence, category: '经济理财-财经' }),
      categorized({ bookmarkId: 'fin-b', bookId: 'yacht', markText: another, category: ' 经济理财-财经 ' }),
      categorized({ bookmarkId: 'frag', bookId: 'rich', markText: '但是这句接上文。', category: '经济理财-财经' }),
      categorized({ bookmarkId: 'mgmt', bookId: 'mgmt', markText: third, category: '经济理财-管理' }),
      categorized({ bookmarkId: 'novel', bookId: 'novel', markText: sentence, category: '文学-小说' }),
    ]
    const drawn = (section: string, sub?: string) => pickEncounters(categoryPool(rows, section, sub), now, 10, () => 0).map((item) => item.bookmarkId).sort()
    expect(drawn('经济理财', '财经')).toEqual(['fin-a', 'fin-b'])
    expect(drawn('经济理财', '全部')).toEqual(['fin-a', 'fin-b', 'mgmt'])
    expect(drawn('经济理财')).toEqual(['fin-a', 'fin-b', 'mgmt'])
    expect(drawn('')).toEqual(['fin-a', 'fin-b', 'mgmt', 'novel'])
    expect(pageSectionHighlights(rows.map((row) => sectionLine(row)), 'category', '经济理财', 0, 10, '财经').lines.map((item) => item.bookmarkId)).toContain('frag')
  })
})

function listedIds(lines: Array<SectionLine & { markText: string }>, view: 'category' | 'group', section: string): string[] {
  return pageSectionHighlights(lines, view, section, 0, 40).lines.map((item) => item.bookmarkId)
}

function ids(lines: Array<SectionLine & { markText: string }>, view: 'category' | 'group', section: string, sub?: string): string[] {
  return pageSectionHighlights(lines, view, section, 0, 40, sub).lines.map((item) => item.bookmarkId).sort()
}

function categorized(patch: Partial<EncounterCandidate> & Pick<EncounterCandidate, 'bookmarkId' | 'markText'> & { category: string | null }): EncounterCandidate & { category: string | null } {
  return { ...line(patch), category: patch.category }
}

function sectionLine(patch: Partial<SectionLine> & Pick<SectionLine, 'bookmarkId'> & { markText?: string }): SectionLine & { markText: string } {
  return {
    bookId: 'book',
    title: '旧书',
    chapterUid: 1,
    chapterIdx: 1,
    range: null,
    finishReading: false,
    progress: 20,
    category: null,
    groupNames: [],
    markText: '他把窗打开，夜里的风就这样进来了。',
    ...patch,
  }
}

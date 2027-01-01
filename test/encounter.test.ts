import { describe, expect, it } from 'vitest'
import { aggregateEncounters, categoryPool, encounterHistoryLimit, highlightLength, inLengthFilter, inReadingScope, isForgotten, isStandaloneSentence, lengthFilter, pageSectionHighlights, pickEncounters, readingScope, rememberEncounters, sectionPageMax, type EncounterCandidate, type SectionLine } from '../src/shared/encounter'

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

  it('九十天内读过不算遗忘，更早或没有阅读时间算遗忘', () => {
    const recent = Math.floor(new Date(2026, 8, 1).getTime() / 1000)
    const ancient = Math.floor(new Date(2024, 0, 1).getTime() / 1000)
    expect(isForgotten(recent, now)).toBe(false)
    expect(isForgotten(ancient, now)).toBe(true)
    expect(isForgotten(null, now)).toBe(true)
    expect(isForgotten(0, now)).toBe(true)
  })

  it('最近读过的书、多行、省略号、短句和连接词开头都能被抽到', () => {
    const recentTime = Math.floor(new Date(2026, 8, 1).getTime() / 1000)
    const recent = line({
      bookmarkId: 'recent',
      bookId: 'recent-book',
      title: '新书',
      markText: '他把灯关掉，房间就这样安静下来。',
      readUpdateTime: recentTime,
    })
    const multi = '  他把窗打开。\n夜里的风进来了。  '
    const pool = [
      recent,
      line({ bookmarkId: 'multi', bookId: 'multi-book', markText: multi }),
      line({ bookmarkId: 'ellipsis', bookId: 'ellipsis-book', markText: '他把窗打开，夜里的风就这样……进来了。' }),
      line({ bookmarkId: 'short', bookId: 'short-book', markText: '好。' }),
      line({ bookmarkId: 'connective', bookId: 'connective-book', markText: '但是夜里的风就这样进来了。' }),
      line({ bookmarkId: 'blank', bookId: 'blank-book', markText: '  \n\t  ' }),
      line({ bookmarkId: 'empty', bookId: 'empty-book', markText: '' }),
    ]
    expect(isForgotten(recent.readUpdateTime, now)).toBe(false)
    expect(isStandaloneSentence(multi)).toBe(false)
    expect(isStandaloneSentence('他把窗打开，夜里的风就这样……进来了。')).toBe(false)
    expect(isStandaloneSentence('好。')).toBe(false)
    expect(isStandaloneSentence('但是夜里的风就这样进来了。')).toBe(false)
    const drawn = pickEncounters(pool, now, 50, () => 0, [])
    expect(drawn.map((item) => item.bookmarkId).sort()).toEqual(['connective', 'ellipsis', 'multi', 'recent', 'short'])
    expect(drawn.find((item) => item.bookmarkId === 'multi')?.markText).toBe('他把窗打开。\n夜里的风进来了。')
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

  it('只带上一批句子时，更早的书会立刻回来；出现过的句子都带上才会继续换书', () => {
    const pool = distinctBooks(9)
    const random = () => 0
    const first = pickEncounters(pool, now, 3, random)
    const second = pickEncounters(pool, now, 3, random, first.map((item) => item.bookmarkId))
    const early = new Set(first.map((item) => item.bookId))
    const recent = new Set(second.map((item) => item.bookId))
    const third = pickEncounters(pool, now, 3, random, second.map((item) => item.bookmarkId))
    expect(third.some((item) => early.has(item.bookId))).toBe(true)
    const held = pickEncounters(pool, now, 3, random, [...first, ...second].map((item) => item.bookmarkId))
    expect(held.every((item) => !early.has(item.bookId) && !recent.has(item.bookId))).toBe(true)
    expect(new Set(held.map((item) => item.bookId)).size).toBe(3)
  })

  it('更早出现过的书，即使那一句已经抽过，也先于后来的书回来', () => {
    const pool = [
      line({ bookmarkId: 'old-only', bookId: 'early', title: '早', markText: '他把窗打开，夜里的风就这样进来了。' }),
      line({ bookmarkId: 'mid-only', bookId: 'mid', title: '中', markText: '她把信收回抽屉，没有再提起这件事。' }),
      line({ bookmarkId: 'late-a', bookId: 'late', title: '晚', markText: '海面忽然静了下来，灯塔却还亮着。' }),
      line({ bookmarkId: 'late-b', bookId: 'late', title: '晚', markText: '他把地图折好，决定明天再出发。' }),
    ]
    const next = pickEncounters(pool, now, 3, () => 0, ['old-only', 'mid-only', 'late-a'])
    expect(new Set(next.map((item) => item.bookId))).toEqual(new Set(['early', 'mid', 'late']))
    expect(next.find((item) => item.bookId === 'late')?.bookmarkId).toBe('late-b')
  })

  it('新书用完后，下一次回到更早出现的书，而不是刚看过的那一批', () => {
    const pool = distinctBooks(9)
    const shown = ['mark-1', 'mark-2', 'mark-3', 'mark-4', 'mark-5', 'mark-6', 'mark-7', 'mark-8', 'mark-0']
    const next = pickEncounters(pool, now, 3, () => 0.999, shown)
    expect(new Set(next.map((item) => item.bookId))).toEqual(new Set(['book-1', 'book-2', 'book-3']))
  })

  it('同一批书不够才重复一本，下一轮仍先抽还没出现过的书', () => {
    const sentence = '他把窗打开，夜里的风就这样进来了。'
    const another = '她把信收回抽屉，没有再提起这件事。'
    const pool = [
      line({ bookmarkId: 'a1', bookId: 'alpha', title: '甲', markText: sentence }),
      line({ bookmarkId: 'a2', bookId: 'alpha', title: '甲', markText: another }),
      line({ bookmarkId: 'b1', bookId: 'beta', title: '乙', markText: '海面忽然静了下来，灯塔却还亮着。' }),
      line({ bookmarkId: 'b2', bookId: 'beta', title: '乙', markText: '他把地图折好，决定明天再出发。' }),
    ]
    const first = pickEncounters(pool, now, 3, () => 0)
    expect(first).toHaveLength(3)
    expect(new Set(first.map((item) => item.bookId)).size).toBe(2)
    const second = pickEncounters([
      ...pool,
      line({ bookmarkId: 'g1', bookId: 'gamma', title: '丙', markText: '他把灯关掉，房间就这样安静下来。' }),
    ], now, 3, () => 0, first.map((item) => item.bookmarkId))
    expect(new Set(second.map((item) => item.bookId))).toEqual(new Set(['gamma', 'alpha', 'beta']))
  })

  it('连续多轮尽量换不同的书，书都出现过后回到更早出现的那一批', () => {
    const pool = distinctBooks(9)
    const random = () => 0
    const rounds: string[][] = []
    let history: string[] = []
    for (let index = 0; index < 4; index += 1) {
      const batch = pickEncounters(pool, now, 3, random, history)
      expect(batch).toHaveLength(3)
      expect(new Set(batch.map((item) => item.bookId)).size).toBe(3)
      rounds.push(batch.map((item) => item.bookId))
      history = [...history, ...batch.map((item) => item.bookmarkId)]
    }
    expect(new Set(rounds.slice(0, 3).flat()).size).toBe(9)
    expect(new Set(rounds[3])).toEqual(new Set(rounds[0]))
    for (let index = 1; index < 3; index += 1) {
      const seen = new Set(rounds.slice(0, index).flat())
      expect(rounds[index]!.every((bookId) => !seen.has(bookId))).toBe(true)
    }
  })

  it('候选不超过条数时，连续重新随机会换顺序', () => {
    const sentence = '他把窗打开，夜里的风就这样进来了。'
    const two = [
      line({ bookmarkId: 'a', bookId: 'alpha', title: '甲', markText: sentence }),
      line({ bookmarkId: 'b', bookId: 'beta', title: '乙', markText: '她把信收回抽屉，没有再提起这件事。' }),
    ]
    expectOrdersChange(two, () => 0)
    expectOrdersChange(two, () => 0.999)
    const five = Array.from({ length: 5 }, (_, index) => line({
      bookmarkId: `m-${index}`,
      bookId: `book-${index}`,
      title: `书${index}`,
      markText: sentence,
    }))
    expectOrdersChange(five, () => 0)
    expectOrdersChange(five, () => 0.999)
  })

  it('记得已经抽过的句子，超长时留下最近的', () => {
    expect(rememberEncounters(['a', 'b'], ['c', 'b'])).toEqual(['a', 'b', 'c', 'b'])
    expect(rememberEncounters(['a', 'b', 'c'], ['d'], 3)).toEqual(['b', 'c', 'd'])
    expect(encounterHistoryLimit).toBe(4000)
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

  it('去掉空白后没有字的划线不参与随机', () => {
    expect(pickEncounters([
      line({ bookmarkId: 'blank', markText: '   \n\t' }),
      line({ bookmarkId: 'empty', markText: '' }),
    ], now)).toEqual([])
    const drawn = pickEncounters([
      line({ bookmarkId: 'blank', markText: '  ' }),
      line({ bookmarkId: 'kept', markText: '但是这句接上文。' }),
    ], now, 5, () => 0, [])
    expect(drawn.map((item) => item.bookmarkId)).toEqual(['kept'])
    expect(drawn[0]?.markText).toBe('但是这句接上文。')
  })

  it('长度筛选默认全部，未知取值也当作全部', () => {
    expect(lengthFilter(undefined)).toBe('all')
    expect(lengthFilter(null)).toBe('all')
    expect(lengthFilter('')).toBe('all')
    expect(lengthFilter('nope')).toBe('all')
    expect(lengthFilter('all')).toBe('all')
    expect(lengthFilter('exclude-long')).toBe('exclude-long')
    expect(lengthFilter('only-long')).toBe('only-long')
  })

  it('按去掉空白后的 Unicode 码点数判断 200 字以上', () => {
    const chars = (count: number, unit = '字') => unit.repeat(count)
    expect(highlightLength(`  ${chars(199)}  `)).toBe(199)
    expect(highlightLength(chars(200))).toBe(200)
    expect(highlightLength(chars(201))).toBe(201)
    expect(inLengthFilter(chars(199), 'all')).toBe(true)
    expect(inLengthFilter(chars(200), 'all')).toBe(true)
    expect(inLengthFilter(chars(199), 'exclude-long')).toBe(true)
    expect(inLengthFilter(chars(200), 'exclude-long')).toBe(false)
    expect(inLengthFilter(chars(201), 'exclude-long')).toBe(false)
    expect(inLengthFilter(chars(199), 'only-long')).toBe(false)
    expect(inLengthFilter(chars(200), 'only-long')).toBe(true)
    expect(inLengthFilter(chars(201), 'only-long')).toBe(true)
    const emoji199 = chars(199, '😀')
    const emoji200 = chars(200, '😀')
    expect(emoji199.length).toBe(398)
    expect(highlightLength(emoji199)).toBe(199)
    expect(highlightLength(emoji200)).toBe(200)
    expect(inLengthFilter(emoji199, 'only-long')).toBe(false)
    expect(inLengthFilter(emoji200, 'only-long')).toBe(true)
    expect(inLengthFilter(emoji199, 'exclude-long')).toBe(true)
    expect(inLengthFilter(` ${chars(200, '，')} `, 'only-long')).toBe(true)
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

  it('随机池可以收在一级分类和已选的二级分类里，有字的半句也进随机', () => {
    const sentence = '他把窗打开，夜里的风就这样进来了。'
    const another = '她把信收回抽屉，没有再提起这件事。'
    const third = '他把地图折好，决定明天再出发。'
    const recent = Math.floor(now.getTime() / 1000) - 2 * 86400
    const rows = [
      categorized({ bookmarkId: 'fin-a', bookId: 'rich', markText: sentence, category: '经济理财-财经' }),
      categorized({ bookmarkId: 'fin-b', bookId: 'yacht', markText: another, category: ' 经济理财-财经 ' }),
      categorized({ bookmarkId: 'frag', bookId: 'rich', markText: '但是这句接上文。', category: '经济理财-财经', readUpdateTime: recent }),
      categorized({ bookmarkId: 'blank', bookId: 'rich', markText: '   ', category: '经济理财-财经' }),
      categorized({ bookmarkId: 'mgmt', bookId: 'mgmt', markText: third, category: '经济理财-管理' }),
      categorized({ bookmarkId: 'biz', bookId: 'biz', markText: '好。', category: '经济理财-商业', readUpdateTime: recent }),
      categorized({ bookmarkId: 'novel', bookId: 'novel', markText: sentence, category: '文学-小说' }),
    ]
    const drawn = (section: string, sub?: string) => pickEncounters(categoryPool(rows, section, sub), now, 50, () => 0, []).map((item) => item.bookmarkId).sort()
    expect(isForgotten(recent, now)).toBe(false)
    expect(isStandaloneSentence('但是这句接上文。')).toBe(false)
    expect(isStandaloneSentence('好。')).toBe(false)
    expect(drawn('经济理财', '财经')).toEqual(['fin-a', 'fin-b', 'frag'])
    expect(drawn('经济理财', '商业')).toEqual(['biz'])
    expect(drawn('经济理财', '全部')).toEqual(['biz', 'fin-a', 'fin-b', 'frag', 'mgmt'])
    expect(drawn('经济理财')).toEqual(['biz', 'fin-a', 'fin-b', 'frag', 'mgmt'])
    expect(drawn('')).toEqual(['biz', 'fin-a', 'fin-b', 'frag', 'mgmt', 'novel'])
    const many = Array.from({ length: 82 }, (_, index) => categorized({
      bookmarkId: `biz-${index}`,
      bookId: `biz-book-${index % 10}`,
      markText: index % 2 === 0 ? '好。' : '但是这句接上文。',
      category: '经济理财-商业',
      readUpdateTime: recent,
    }))
    const commercial = pickEncounters(categoryPool(many, '经济理财', '商业'), now, 50, () => 0.5, [])
    expect(commercial).toHaveLength(50)
    expect(new Set(commercial.map((item) => item.bookmarkId)).size).toBe(50)
    expect(pageSectionHighlights(rows.map((row) => sectionLine(row)), 'category', '经济理财', 0, 10, '财经').lines.map((item) => item.bookmarkId)).toContain('frag')
  })
})

function expectOrdersChange(pool: EncounterCandidate[], random: () => number) {
  let history: string[] = []
  const orders: string[][] = []
  for (let round = 0; round < 4; round += 1) {
    const batch = pickEncounters(pool, now, 50, random, history)
    const ids = batch.map((item) => item.bookmarkId)
    expect(new Set(ids)).toEqual(new Set(pool.map((item) => item.bookmarkId)))
    expect(ids).toHaveLength(pool.length)
    orders.push(ids)
    history = [...history, ...ids]
  }
  for (let index = 1; index < orders.length; index += 1) {
    expect(orders[index]).not.toEqual(orders[index - 1])
  }
}

function distinctBooks(count: number): EncounterCandidate[] {
  const sentence = '他把窗打开，夜里的风就这样进来了。'
  return Array.from({ length: count }, (_, index) => line({
    bookmarkId: `mark-${index}`,
    bookId: `book-${index}`,
    title: `书${index}`,
    markText: sentence,
  }))
}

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

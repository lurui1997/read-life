import { describe, expect, it } from 'vitest'
import { createApp } from '../src/server/app'
import { groupBooks } from '../src/server/shelf'
import { createWereadClient, SKILL_VERSION } from '../src/server/weread'
import { fakeWeread, highlights, localTimestamp, progress, shelfBook, tempDb } from './helpers'
import { runSync } from '../src/server/sync'

describe('网页接口', () => {
  it('开启登录后，未登录不能看书架，注册后可以', async () => {
    const db = tempDb()
    const app = createApp({ db, createClient: () => fakeWeread({}), authRequired: true })
    const denied = await app.request('/api/books')
    expect(denied.status).toBe(401)
    const registered = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'reader', email: 'a@b.co', password: 'password1' }),
    })
    expect(registered.status).toBe(200)
    const cookie = registered.headers.get('set-cookie') ?? ''
    const books = await app.request('/api/books', { headers: { cookie: cookie.split(';')[0] ?? '' } })
    expect(books.status).toBe(200)
    const chinese = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: '读者甲', email: 'c@b.co', password: 'password1' }),
    })
    expect(chinese.status).toBe(200)
    db.close()
  })

  it('响应里没有 API Key，鉴权失败时旧 Key 还在', async () => {
    const db = tempDb()
    db.setApiKey('old-secret-key')
    const app = createApp({
      db,
      createClient: (apiKey) =>
        fakeWeread({
          '/user/notebooks': () => {
            if (apiKey !== 'valid-key') throw new Error('no')
            return { books: [], hasMore: 0 }
          },
        }),
    })
    const denied = await app.request('/api/key', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: 'new-secret-key' }),
    })
    expect(denied.status).toBe(400)
    expect(db.getApiKey()).toBe('old-secret-key')

    const saved = await app.request('/api/key', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: 'valid-key' }),
    })
    expect(saved.status).toBe(200)
    expect(await saved.json()).toEqual({ configured: true })

    const bodies = [
      await (await app.request('/api/key')).text(),
      await (await app.request('/api/books')).text(),
      await (await app.request('/api/sync')).text(),
    ]
    for (const body of bodies) {
      expect(body).not.toContain('valid-key')
      expect(body).not.toContain('old-secret-key')
    }
    db.close()
  })

  it('没有 Key 时不启动同步，也不写同步记录', async () => {
    const db = tempDb()
    const app = createApp({ db, createClient: () => fakeWeread({}) })
    const response = await app.request('/api/sync', { method: 'POST' })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: '尚未绑定微信读书' })
    expect(db.latestSync()).toBeNull()
    db.close()
  })

  it('同步进行中再次触发不重入', async () => {
    const db = tempDb()
    db.setApiKey('k')
    let release: (() => void) | undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let shelfCalls = 0
    const app = createApp({
      db,
      createClient: () =>
        fakeWeread({
          '/shelf/sync': async () => {
            shelfCalls += 1
            await gate
            return { books: [] }
          },
          '/user/notebooks': () => ({ books: [], hasMore: 0 }),
        }),
    })
    const first = await app.request('/api/sync', { method: 'POST' })
    const second = await app.request('/api/sync?force=1', { method: 'POST' })
    expect(await first.json()).toMatchObject({ running: true, phase: 'shelf', total: 0 })
    expect((await second.json()).running).toBe(true)
    expect(shelfCalls).toBe(1)
    release?.()
    await new Promise((resolve) => setTimeout(resolve, 20))
    const done = await app.request('/api/sync')
    expect((await done.json()).running).toBe(false)
    db.close()
  })

  it('书页按章节和 range 起点排序，缺席的书仍能按 id 读到', () => {
    const db = tempDb()
    const early = localTimestamp(2024, 3, 2, 9)
    const late = localTimestamp(2026, 1, 4, 18)
    const olderInYear = localTimestamp(2026, 1, 1, 8)
    db.upsertShelfBook(shelfBook({ bookId: 'new', title: '新年晚', readUpdateTime: late }))
    db.upsertShelfBook(shelfBook({ bookId: 'new-early', title: '新年早', readUpdateTime: olderInYear }))
    db.upsertShelfBook(shelfBook({ bookId: 'old', title: '旧年', readUpdateTime: early }))
    db.upsertShelfBook(shelfBook({ bookId: 'unknown', title: '没时间', readUpdateTime: null }))
    db.markAbsentOffShelf(['new', 'new-early', 'old', 'unknown'])
    db.replaceHighlights(
      'new',
      3,
      [
        { chapterUid: 2, chapterIdx: 2, title: '后章' },
        { chapterUid: 1, chapterIdx: 1, title: '前章' },
      ],
      [
        { bookmarkId: 'b', chapterUid: 1, markText: '后句', range: '20-30' },
        { bookmarkId: 'a', chapterUid: 1, markText: '前句', range: '5-8' },
        { bookmarkId: 'c', chapterUid: 1, markText: '坏位置', range: '不是数字' },
        { bookmarkId: 'd', chapterUid: 2, markText: '第二章', range: '1-2' },
      ],
    )
    const detail = db.getBookDetail('new')
    expect(detail?.chapters.map((chapter) => chapter.title)).toEqual(['前章', '后章'])
    expect(detail?.chapters[0]?.highlights.map((item) => item.bookmarkId)).toEqual(['a', 'b', 'c'])
    const grouped = groupBooks(db.listOnShelf())
    expect(grouped.groups.map((group) => group.year)).toEqual(['2026', '2024', '未知'])
    expect(grouped.groups[0]?.books.map((book) => book.bookId)).toEqual(['new', 'new-early'])
    const zeroTime = groupBooks([
      {
        bookId: 'zero',
        title: '没有时间',
        author: '',
        cover: '',
        readUpdateTime: 0,
        progress: null,
        readingTimeSeconds: null,
        highlightCount: 0,
        finishReading: false,
        category: null,
        newRating: null,
        ratingLabel: null,
      },
      ...(grouped.groups[0]?.books ?? []),
    ])
    expect(zeroTime.groups.map((group) => group.year)).toEqual(['2026', '未知'])

    db.markAbsentOffShelf(['old'])
    expect(db.listOnShelf().map((book) => book.bookId)).toEqual(['old'])
    expect(db.getBookDetail('new')?.onShelf).toBe(false)
    expect(db.getBookDetail('new')?.highlightCount).toBe(4)
    db.close()
  })

  it('没有入库的书返回 404', async () => {
    const db = tempDb()
    const app = createApp({ db, createClient: () => fakeWeread({}) })
    const response = await app.request('/api/books/missing')
    expect(response.status).toBe(404)
    db.close()
  })
})

describe('开屏一句', () => {
  it('随机划线只要有字就返回，近读的书和不成句的划线也在里面', async () => {
    const db = tempDb()
    const ancient = Math.floor(Date.now() / 1000) - 400 * 86400
    const recent = Math.floor(Date.now() / 1000) - 2 * 86400
    db.upsertShelfBook(shelfBook({ bookId: 'old', title: '旧书', readUpdateTime: ancient }))
    db.upsertShelfBook(shelfBook({ bookId: 'new', title: '新书', readUpdateTime: recent }))
    db.replaceHighlights('old', 2, [{ chapterUid: 4, chapterIdx: 1, title: '夜' }], [
      { bookmarkId: 'frag', chapterUid: 4, markText: '但是这句接上文。', range: null },
      { bookmarkId: 'line', chapterUid: 4, markText: '他把窗打开，夜里的风就这样进来了。', range: '10-20' },
    ])
    db.replaceHighlights('new', 1, [{ chapterUid: 1, chapterIdx: 1, title: '灯' }], [
      { bookmarkId: 'fresh', chapterUid: 1, markText: '他把灯关掉，房间就这样安静下来。', range: null },
    ])
    const app = createApp({ db, createClient: () => fakeWeread({}) })
    const body = await (await app.request('/api/encounter?count=10')).json() as { encounters: Array<{ bookmarkId: string; markText: string }> }
    expect(body.encounters.map((item) => item.bookmarkId).sort()).toEqual(['frag', 'fresh', 'line'])
    expect(body.encounters.map((item) => item.markText)).toEqual(expect.arrayContaining([
      '但是这句接上文。',
      '他把灯关掉，房间就这样安静下来。',
      '他把窗打开，夜里的风就这样进来了。',
    ]))
    db.setShare(undefined, { enabled: true, token: 'tok' })
    const shared = await (await app.request('/api/public/shelves/tok/encounter?count=10')).json() as { encounters: Array<{ bookmarkId: string }> }
    expect(shared.encounters.map((item) => item.bookmarkId).sort()).toEqual(['frag', 'fresh', 'line'])
    const grouped = await (await app.request('/api/encounter?view=group&count=10')).json() as { sections: Array<{ key: string; lineCount: number; bookCount: number }> }
    expect(grouped.sections.find((section) => section.key === '未分组')).toMatchObject({ lineCount: 3, bookCount: 2 })
    const lines = await (await app.request(`/api/encounter/lines?view=group&section=${encodeURIComponent('未分组')}`)).json() as { total: number; encounters: Array<{ bookmarkId: string; markText: string }> }
    expect(lines.total).toBe(3)
    expect(lines.encounters.map((item) => item.bookmarkId)).toEqual(['line', 'frag', 'fresh'])
    expect(lines.encounters.map((item) => item.markText)).toContain('但是这句接上文。')
    db.close()
  })

  it('count 决定每次抽出几条，超出范围时夹紧', async () => {
    const db = tempDb()
    const ancient = Math.floor(Date.now() / 1000) - 400 * 86400
    db.upsertShelfBook(shelfBook({ bookId: 'old', title: '旧书', readUpdateTime: ancient }))
    db.replaceHighlights('old', 2, [{ chapterUid: 4, chapterIdx: 1, title: '夜' }], [
      { bookmarkId: 'one', chapterUid: 4, markText: '他把窗打开，夜里的风就这样进来了。', range: '10-20' },
      { bookmarkId: 'two', chapterUid: 4, markText: '他把灯关掉，房间就这样安静下来。', range: '30-40' },
    ])
    const app = createApp({ db, createClient: () => fakeWeread({}) })
    expect((await (await app.request('/api/encounter?count=1')).json()).encounters).toHaveLength(1)
    expect((await (await app.request('/api/encounter?count=99')).json()).encounters).toHaveLength(2)
    expect((await (await app.request('/api/encounter?count=0')).json()).encounters).toHaveLength(1)
    db.close()
  })

  it('连续随机先换书，书都出现过后回到更早的书，过长的排除列表留下最近的', async () => {
    const db = tempDb()
    const ancient = Math.floor(Date.now() / 1000) - 400 * 86400
    const line = '他把窗打开，夜里的风就这样进来了。'
    const chapter = [{ chapterUid: 1, chapterIdx: 1, title: '章' }]
    for (let index = 0; index < 9; index += 1) {
      const bookId = `book-${index}`
      db.upsertShelfBook(shelfBook({ bookId, title: `书${index}`, readUpdateTime: ancient, category: '文学-小说' }))
      db.replaceHighlights(bookId, 1, chapter, [
        { bookmarkId: `mark-${index}`, chapterUid: 1, markText: line, range: null },
      ])
    }
    const app = createApp({ db, createClient: () => fakeWeread({}) })
    const draw = async (exclude: string[], path = '/api/encounter') => {
      const response = await app.request(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ count: 3, scope: 'all', view: 'flat', exclude }),
      })
      const body = await response.json() as { encounters: Array<{ bookmarkId: string; bookId: string }> }
      return body.encounters
    }
    const first = await draw([])
    const second = await draw(first.map((item) => item.bookmarkId))
    const third = await draw([...first, ...second].map((item) => item.bookmarkId))
    const rounds = [first, second, third].map((round) => round.map((item) => item.bookId))
    expect(rounds.every((round) => new Set(round).size === 3)).toBe(true)
    expect(new Set(rounds.flat()).size).toBe(9)
    const again = await draw([...first, ...second, ...third].map((item) => item.bookmarkId))
    expect(new Set(again.map((item) => item.bookmarkId))).toEqual(new Set(first.map((item) => item.bookmarkId)))
    db.setShare(undefined, { enabled: true, token: 'tok' })
    const shared = await draw([...first, ...second, ...third].map((item) => item.bookmarkId), '/api/public/shelves/tok/encounter')
    expect(new Set(shared.map((item) => item.bookmarkId))).toEqual(new Set(first.map((item) => item.bookmarkId)))

    db.close()

    const cappedDb = tempDb()
    cappedDb.upsertShelfBook(shelfBook({ bookId: 'kept', title: '留下', readUpdateTime: ancient }))
    cappedDb.replaceHighlights('kept', 2, chapter, [
      { bookmarkId: 'shown', chapterUid: 1, markText: line, range: null },
      { bookmarkId: 'other', chapterUid: 1, markText: '她把信收回抽屉，没有再提起这件事。', range: '20-40' },
    ])
    const cappedApp = createApp({ db: cappedDb, createClient: () => fakeWeread({}) })
    const capped = await cappedApp.request('/api/encounter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        count: 1,
        exclude: [...Array.from({ length: 4000 }, (_, index) => `old-${index}`), 'shown'],
      }),
    })
    const cappedIds = (await capped.json() as { encounters: Array<{ bookmarkId: string }> }).encounters.map((item) => item.bookmarkId)
    expect(cappedIds).toEqual(['other'])
    cappedDb.close()
  })

  it('可以只看已读完或进行中的书', async () => {
    const db = tempDb()
    const ancient = Math.floor(Date.now() / 1000) - 400 * 86400
    const line = '他把窗打开，夜里的风就这样进来了。'
    db.upsertShelfBook(shelfBook({ bookId: 'done', title: '读完', readUpdateTime: ancient, finishReading: true }))
    db.upsertShelfBook(shelfBook({ bookId: 'open', title: '在读', readUpdateTime: ancient }))
    db.upsertShelfBook(shelfBook({ bookId: 'new', title: '未读', readUpdateTime: ancient }))
    db.setProgress('open', 40, 120, { kind: 'time', time: ancient })
    db.replaceHighlights('done', 1, [{ chapterUid: 1, chapterIdx: 1, title: '章' }], [
      { bookmarkId: 'done-line', chapterUid: 1, markText: line, range: null },
    ])
    db.replaceHighlights('open', 1, [{ chapterUid: 1, chapterIdx: 1, title: '章' }], [
      { bookmarkId: 'open-line', chapterUid: 1, markText: line, range: null },
    ])
    db.replaceHighlights('new', 1, [{ chapterUid: 1, chapterIdx: 1, title: '章' }], [
      { bookmarkId: 'new-line', chapterUid: 1, markText: line, range: null },
    ])
    const app = createApp({ db, createClient: () => fakeWeread({}) })
    const ids = async (scope: string) => {
      const body = await (await app.request(`/api/encounter?count=10&scope=${scope}`)).json() as { encounters: Array<{ bookmarkId: string }> }
      return body.encounters.map((item) => item.bookmarkId).sort()
    }
    expect(await ids('finished')).toEqual(['done-line'])
    expect(await ids('reading')).toEqual(['open-line'])
    expect(await ids('all')).toEqual(['done-line', 'new-line', 'open-line'])
    expect(await ids('nope')).toEqual(['done-line', 'new-line', 'open-line'])
    const sectionIds = async (scope: string) => {
      const body = await (await app.request(`/api/encounter/lines?view=category&scope=${scope}&section=${encodeURIComponent('未分类')}`)).json() as { total: number; encounters: Array<{ bookmarkId: string }> }
      return { total: body.total, ids: body.encounters.map((item) => item.bookmarkId).sort() }
    }
    expect(await sectionIds('finished')).toEqual({ total: 1, ids: ['done-line'] })
    expect(await sectionIds('reading')).toEqual({ total: 1, ids: ['open-line'] })
    expect(await sectionIds('all')).toEqual({ total: 3, ids: ['done-line', 'new-line', 'open-line'] })
    const again = await app.request('/api/encounter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ count: 1, scope: 'all', view: 'flat', exclude: ['done-line'] }),
    })
    const againIds = (await again.json() as { encounters: Array<{ bookmarkId: string }> }).encounters.map((item) => item.bookmarkId)
    expect(againIds).toHaveLength(1)
    expect(againIds[0]).not.toBe('done-line')
    db.close()
  })

  it('可以按分类和分组聚合成段', async () => {
    const db = tempDb()
    const ancient = Math.floor(Date.now() / 1000) - 400 * 86400
    const line = '他把窗打开，夜里的风就这样进来了。'
    const second = '她把信收回抽屉，没有再提起这件事。'
    db.upsertShelfBook(shelfBook({ bookId: 'lit', title: '文', readUpdateTime: ancient, category: '文学-小说' }))
    db.upsertShelfBook(shelfBook({ bookId: 'his', title: '史', readUpdateTime: ancient, category: '历史' }))
    db.replaceHighlights('lit', 3, [{ chapterUid: 1, chapterIdx: 1, title: '章' }], [
      { bookmarkId: 'lit-a', chapterUid: 1, markText: line, range: null },
      { bookmarkId: 'lit-b', chapterUid: 1, markText: second, range: null },
      { bookmarkId: 'lit-short', chapterUid: 1, markText: '但是这句接上文。', range: null },
    ])
    db.replaceHighlights('his', 1, [{ chapterUid: 1, chapterIdx: 1, title: '章' }], [
      { bookmarkId: 'his-a', chapterUid: 1, markText: line, range: null },
    ])
    db.replaceArchiveGroups([{ name: '枕边', bookIds: ['lit'] }])
    const app = createApp({ db, createClient: () => fakeWeread({}) })
    const indexText = await (await app.request('/api/encounter?view=category&count=1')).text()
    expect(indexText).not.toContain(line)
    expect(indexText).not.toContain('但是这句接上文。')
    const categories = JSON.parse(indexText) as { sections: Array<{ key: string; lineCount: number; bookCount: number }> }
    expect(categories.sections.map((section) => [section.key, section.lineCount, section.bookCount])).toEqual([
      ['文学', 3, 1],
      ['历史', 1, 1],
    ])
    const literature = await (await app.request(`/api/encounter/lines?view=category&section=${encodeURIComponent('文学')}`)).json() as { total: number; encounters: Array<{ bookmarkId: string }> }
    expect(literature.total).toBe(3)
    expect(literature.encounters.map((item) => item.bookmarkId)).toEqual(['lit-a', 'lit-b', 'lit-short'])
    const history = await (await app.request(`/api/encounter/lines?view=category&section=${encodeURIComponent('历史')}&scope=all`)).json() as { total: number; encounters: Array<{ bookmarkId: string }> }
    expect(history.total).toBe(1)
    expect(history.encounters.map((item) => item.bookmarkId)).toEqual(['his-a'])
    const groups = await (await app.request('/api/encounter?view=group&count=5')).json() as { sections: Array<{ key: string; lineCount: number }> }
    expect(groups.sections.map((section) => [section.key, section.lineCount])).toEqual([
      ['枕边', 3],
      ['未分组', 1],
    ])
    const bedside = await (await app.request(`/api/encounter/lines?view=group&section=${encodeURIComponent('枕边')}&limit=2&offset=0`)).json() as { total: number; limit: number; encounters: Array<{ bookmarkId: string }> }
    const bedsideRest = await (await app.request(`/api/encounter/lines?view=group&section=${encodeURIComponent('枕边')}&limit=2&offset=2`)).json() as { encounters: Array<{ bookmarkId: string }> }
    expect(bedside.total).toBe(3)
    expect(bedside.limit).toBe(2)
    expect([...bedside.encounters, ...bedsideRest.encounters].map((item) => item.bookmarkId)).toEqual(['lit-a', 'lit-b', 'lit-short'])
    const flat = await (await app.request('/api/encounter?count=10')).json() as { encounters: Array<{ bookmarkId: string }>; sections?: unknown }
    expect(flat.encounters.map((item) => item.bookmarkId).sort()).toEqual(['his-a', 'lit-a', 'lit-b', 'lit-short'])
    expect(flat.sections).toBeUndefined()
    expect((await app.request('/api/encounter/lines?view=flat&section=文学')).status).toBe(400)
    expect((await app.request('/api/encounter/lines?view=category')).status).toBe(400)
    const literatureSubs = categories.sections.find((section) => section.key === '文学') as { subs?: Array<{ label: string; bookCount: number; lineCount: number }> }
    expect(literatureSubs.subs).toEqual([{ label: '小说', bookCount: 1, lineCount: 3 }])
    expect((categories.sections.find((section) => section.key === '历史') as { subs?: unknown[] }).subs).toEqual([])
    db.close()
  })

  it('划线分类可以按二级分类过滤，分组忽略这个参数', async () => {
    const db = tempDb()
    const ancient = Math.floor(Date.now() / 1000) - 400 * 86400
    const line = '他把窗打开，夜里的风就这样进来了。'
    db.upsertShelfBook(shelfBook({ bookId: 'rich', title: '富爸爸', readUpdateTime: ancient, category: '经济理财-财经' }))
    db.upsertShelfBook(shelfBook({ bookId: 'yacht', title: '游艇', readUpdateTime: ancient, category: '经济理财-财经' }))
    db.upsertShelfBook(shelfBook({ bookId: 'mgmt', title: '管理', readUpdateTime: ancient, category: '经济理财-管理' }))
    db.upsertShelfBook(shelfBook({ bookId: 'plain', title: '总论', readUpdateTime: ancient, category: '经济理财' }))
    db.upsertShelfBook(shelfBook({ bookId: 'novel', title: '小说', readUpdateTime: ancient, category: '文学-小说' }))
    const chapter = [{ chapterUid: 1, chapterIdx: 1, title: '章' }]
    db.replaceHighlights('rich', 2, chapter, [
      { bookmarkId: 'rich-a', chapterUid: 1, markText: line, range: '1-8' },
      { bookmarkId: 'rich-b', chapterUid: 1, markText: '她把信收回抽屉，没有再提起这件事。', range: '20-30' },
    ])
    db.replaceHighlights('yacht', 1, chapter, [
      { bookmarkId: 'yacht-a', chapterUid: 1, markText: line, range: null },
    ])
    db.replaceHighlights('mgmt', 1, chapter, [
      { bookmarkId: 'mgmt-a', chapterUid: 1, markText: line, range: null },
    ])
    db.replaceHighlights('plain', 1, chapter, [
      { bookmarkId: 'plain-a', chapterUid: 1, markText: '但是这句接上文。', range: null },
    ])
    db.replaceHighlights('novel', 1, chapter, [
      { bookmarkId: 'novel-a', chapterUid: 1, markText: line, range: null },
    ])
    db.replaceArchiveGroups([{ name: '枕边', bookIds: ['rich', 'novel'] }])
    const app = createApp({ db, createClient: () => fakeWeread({}) })
    const index = await (await app.request('/api/encounter?view=category')).json() as {
      sections: Array<{ key: string; bookCount: number; lineCount: number; subs: Array<{ label: string; bookCount: number; lineCount: number }> }>
    }
    expect(index.sections.find((section) => section.key === '经济理财')?.subs).toEqual([
      { label: '财经', bookCount: 2, lineCount: 3 },
      { label: '管理', bookCount: 1, lineCount: 1 },
    ])
    const finance = await (await app.request(`/api/encounter/lines?view=category&section=${encodeURIComponent('经济理财')}&sub=${encodeURIComponent('财经')}`)).json() as { total: number; encounters: Array<{ bookmarkId: string }> }
    expect(finance.total).toBe(3)
    expect(finance.encounters.map((item) => item.bookmarkId)).toEqual(['rich-a', 'rich-b', 'yacht-a'])
    const page = await (await app.request(`/api/encounter/lines?view=category&section=${encodeURIComponent('经济理财')}&sub=${encodeURIComponent('财经')}&limit=1&offset=1`)).json() as { total: number; encounters: Array<{ bookmarkId: string }> }
    expect(page.total).toBe(3)
    expect(page.encounters.map((item) => item.bookmarkId)).toEqual(['rich-b'])
    const all = await (await app.request(`/api/encounter/lines?view=category&section=${encodeURIComponent('经济理财')}&sub=${encodeURIComponent('全部')}`)).json() as { total: number }
    expect(all.total).toBe(5)
    const missing = await (await app.request(`/api/encounter/lines?view=category&section=${encodeURIComponent('经济理财')}&sub=${encodeURIComponent('理财')}`)).json() as { total: number; encounters: unknown[] }
    expect(missing).toMatchObject({ total: 0, encounters: [] })
    const grouped = await (await app.request(`/api/encounter/lines?view=group&section=${encodeURIComponent('枕边')}&sub=${encodeURIComponent('财经')}`)).json() as { total: number; encounters: Array<{ bookmarkId: string }> }
    expect(grouped.total).toBe(3)
    expect(grouped.encounters.map((item) => item.bookmarkId)).toEqual(['rich-a', 'rich-b', 'novel-a'])
    db.setShare(undefined, { enabled: true, token: 'tok' })
    const shared = await (await app.request(`/api/public/shelves/tok/encounter/lines?view=category&section=${encodeURIComponent('经济理财')}&sub=${encodeURIComponent('管理')}`)).json() as { total: number; encounters: Array<{ bookmarkId: string }> }
    expect(shared.total).toBe(1)
    expect(shared.encounters.map((item) => item.bookmarkId)).toEqual(['mgmt-a'])
    db.close()
  })

  it('可以按分类和二级分类随机抽出有字的划线', async () => {
    const db = tempDb()
    const ancient = Math.floor(Date.now() / 1000) - 400 * 86400
    const line = '他把窗打开，夜里的风就这样进来了。'
    const second = '她把信收回抽屉，没有再提起这件事。'
    const third = '他把地图折好，决定明天再出发。'
    db.upsertShelfBook(shelfBook({ bookId: 'rich', title: '富爸爸', readUpdateTime: ancient, category: '经济理财-财经' }))
    db.upsertShelfBook(shelfBook({ bookId: 'yacht', title: '游艇', readUpdateTime: ancient, category: '经济理财-财经', finishReading: true }))
    db.upsertShelfBook(shelfBook({ bookId: 'mgmt', title: '管理', readUpdateTime: ancient, category: '经济理财-管理' }))
    db.upsertShelfBook(shelfBook({ bookId: 'novel', title: '小说', readUpdateTime: ancient, category: '文学-小说' }))
    const chapter = [{ chapterUid: 1, chapterIdx: 1, title: '章' }]
    db.replaceHighlights('rich', 3, chapter, [
      { bookmarkId: 'rich-a', chapterUid: 1, markText: line, range: '1-8' },
      { bookmarkId: 'rich-b', chapterUid: 1, markText: second, range: '20-30' },
      { bookmarkId: 'rich-frag', chapterUid: 1, markText: '但是这句接上文。', range: '40-48' },
    ])
    db.replaceHighlights('yacht', 1, chapter, [
      { bookmarkId: 'yacht-a', chapterUid: 1, markText: line, range: null },
    ])
    db.replaceHighlights('mgmt', 1, chapter, [
      { bookmarkId: 'mgmt-a', chapterUid: 1, markText: third, range: null },
    ])
    db.replaceHighlights('novel', 1, chapter, [
      { bookmarkId: 'novel-a', chapterUid: 1, markText: line, range: null },
    ])
    db.setProgress('rich', 40, 120, { kind: 'time', time: ancient })
    const app = createApp({ db, createClient: () => fakeWeread({}) })
    const ids = async (path: string, init?: RequestInit) => {
      const body = await (await app.request(path, init)).json() as { encounters?: Array<{ bookmarkId: string }>; sections?: unknown }
      expect(body.sections).toBeUndefined()
      return (body.encounters ?? []).map((item) => item.bookmarkId).sort()
    }
    const finance = `/api/encounter?count=10&section=${encodeURIComponent('经济理财')}&sub=${encodeURIComponent('财经')}`
    expect(await ids(finance)).toEqual(['rich-a', 'rich-b', 'rich-frag', 'yacht-a'])
    expect(await ids(`/api/encounter?count=10&section=${encodeURIComponent('经济理财')}`)).toEqual(['mgmt-a', 'rich-a', 'rich-b', 'rich-frag', 'yacht-a'])
    expect(await ids(`/api/encounter?count=10&section=${encodeURIComponent('经济理财')}&sub=${encodeURIComponent('全部')}`)).toEqual(['mgmt-a', 'rich-a', 'rich-b', 'rich-frag', 'yacht-a'])
    expect(await ids('/api/encounter?count=10')).toEqual(['mgmt-a', 'novel-a', 'rich-a', 'rich-b', 'rich-frag', 'yacht-a'])
    expect(await ids(`/api/encounter?count=10&scope=finished&section=${encodeURIComponent('经济理财')}&sub=${encodeURIComponent('财经')}`)).toEqual(['yacht-a'])
    expect(await ids(`/api/encounter?count=10&scope=reading&section=${encodeURIComponent('经济理财')}&sub=${encodeURIComponent('财经')}`)).toEqual(['rich-a', 'rich-b', 'rich-frag'])
    expect(await ids('/api/encounter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ count: 1, scope: 'all', view: 'flat', section: '经济理财', sub: '财经', exclude: ['rich-a', 'rich-b'] }),
    })).toEqual(['yacht-a'])
    const listed = await (await app.request(`/api/encounter/lines?view=category&section=${encodeURIComponent('经济理财')}&sub=${encodeURIComponent('财经')}`)).json() as { encounters: Array<{ bookmarkId: string }> }
    expect(listed.encounters.map((item) => item.bookmarkId)).toContain('rich-frag')
    db.setShare(undefined, { enabled: true, token: 'tok' })
    expect(await ids(`/api/public/shelves/tok/encounter?count=10&section=${encodeURIComponent('经济理财')}&sub=${encodeURIComponent('管理')}`)).toEqual(['mgmt-a'])
    const sharedAgain = await ids('/api/public/shelves/tok/encounter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ count: 2, section: '经济理财', sub: '财经', exclude: ['yacht-a'] }),
    })
    expect(sharedAgain).toContain('yacht-a')
    expect(sharedAgain.filter((id) => id.startsWith('rich-'))).toHaveLength(1)
    expect(await ids(`/api/public/shelves/tok/encounter?count=10&section=${encodeURIComponent('经济理财')}&sub=${encodeURIComponent('财经')}`)).toEqual(['rich-a', 'rich-b', 'rich-frag', 'yacht-a'])
    db.close()
  })

  it('没有合格划线时不占开屏', async () => {
    const db = tempDb()
    const app = createApp({ db, createClient: () => fakeWeread({}) })
    expect(await (await app.request('/api/encounter')).json()).toEqual({ encounters: [] })
    db.close()
  })
})

describe('微信读书客户端', () => {
  it('把接口名和平铺参数发给 gateway', async () => {
    const seen: { url?: string; init?: RequestInit } = {}
    const client = createWereadClient('secret-key', async (url, init) => {
      seen.url = url
      seen.init = init
      return new Response(JSON.stringify({ book: { progress: 1, readingTime: 2 } }))
    })
    await client.call('/book/getprogress', { bookId: '695233' })
    expect(seen.url).toBe('https://i.weread.qq.com/api/agent/gateway')
    expect(new Headers(seen.init?.headers).get('Authorization')).toBe('Bearer secret-key')
    expect(JSON.parse(String(seen.init?.body))).toEqual({
      api_name: '/book/getprogress',
      bookId: '695233',
      skill_version: SKILL_VERSION,
    })
  })

  it('errcode 非 0 视为失败', async () => {
    const client = createWereadClient('k', async () => new Response(JSON.stringify({ errcode: 401, errmsg: '登录失效' })))
    await expect(client.call('/shelf/sync')).rejects.toThrow('登录失效')
  })
})

describe('分享书架', () => {
  it('同一条链接可以看划线和地图，关掉后不能看', async () => {
    const db = tempDb()
    const mark = '把复杂的事情拆成可以行走的一步。'
    db.upsertShelfBook({
      bookId: '1',
      title: '思考的技术',
      author: '甲',
      cover: '',
      readUpdateTime: localTimestamp(2024),
      category: '个人成长-认知思维',
    }, 'owner')
    db.replaceHighlights('1', 2, [{ chapterUid: 1, chapterIdx: 1, title: '章' }], [
      { bookmarkId: 'h1', chapterUid: 1, markText: mark, range: '1-8' },
      { bookmarkId: 'h2', chapterUid: 1, markText: '但是这句接上文。', range: '20-30' },
    ], 'owner')
    db.upsertShelfBook({
      bookId: 'secret',
      title: '不该出现',
      author: '',
      cover: '',
      readUpdateTime: localTimestamp(2024),
      category: '文学-散文',
    }, 'other')
    db.setShare('owner', { enabled: true, token: 'tok' })
    const app = createApp({ db, createClient: () => fakeWeread({}), authRequired: true })

    const locked = await app.request('/api/map')
    expect(locked.status).toBe(401)

    const map = await app.request('/api/public/shelves/tok/map')
    expect(map.status).toBe(200)
    const books = (await map.json() as { books: Array<{ bookId: string }> }).books
    expect(books.map((book) => book.bookId)).toEqual(['1'])

    const quotes = await app.request(`/api/public/shelves/tok/map/quotes?category=${encodeURIComponent('个人成长-认知思维')}`)
    expect(quotes.status).toBe(200)
    expect((await quotes.json() as { quotes: Array<{ markText: string }> }).quotes[0]?.markText).toBe(mark)

    const lines = await app.request('/api/public/shelves/tok/encounter?count=2')
    expect(lines.status).toBe(200)
    expect((await lines.json() as { encounters: Array<{ bookmarkId: string }> }).encounters.map((item) => item.bookmarkId).sort()).toEqual(['h1', 'h2'])
    const section = await app.request(`/api/public/shelves/tok/encounter/lines?view=category&section=${encodeURIComponent('个人成长')}`)
    expect(section.status).toBe(200)
    expect((await section.json() as { total: number; encounters: Array<{ bookmarkId: string }> }).encounters.map((item) => item.bookmarkId)).toEqual(['h1', 'h2'])
    const lockedLines = await app.request('/api/encounter/lines?view=category&section=个人成长')
    expect(lockedLines.status).toBe(401)

    db.disableShare('owner')
    expect((await app.request('/api/public/shelves/tok/map')).status).toBe(404)
    expect((await app.request('/api/public/shelves/tok/encounter')).status).toBe(404)
    expect((await app.request('/api/public/shelves/tok/encounter/lines?view=category&section=个人成长')).status).toBe(404)
    db.close()
  })
})

describe('同步记录给页面', () => {
  it('结束后的状态能被读到，且不含 Key', async () => {
    const db = tempDb()
    db.setApiKey('secret-key')
    await runSync(db, fakeWeread({
      '/shelf/sync': () => ({ books: [shelfBook({ bookId: '1', title: '一' })] }),
      '/user/notebooks': () => ({ books: [{ bookId: '1', noteCount: 0, sort: 1 }], hasMore: 0 }),
      '/book/getprogress': () => progress(1, 2),
      '/book/bookmarklist': () => ({ updated: [], chapters: [] }),
    }), { force: false })
    const app = createApp({ db, createClient: () => fakeWeread({}) })
    const body = await (await app.request('/api/sync')).text()
    expect(body).not.toContain('secret-key')
    expect(JSON.parse(body).last.shelfCount).toBe(1)
    db.close()
  })
})

describe('访客模式与已下线功能', () => {
  it('未登录时默认展示路言七的在架书架、书页、划线与地图，写接口和导出仍需登录', async () => {
    const db = tempDb()
    const app = createApp({ db, createClient: () => fakeWeread({}), authRequired: true })

    const regOwner = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: '路言七', email: 'lu@example.com', password: 'password1' }),
    })
    expect(regOwner.status).toBe(200)
    const ownerId = (await regOwner.json() as { id: string }).id

    const regOther = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: '其他读者', email: 'other@example.com', password: 'password1' }),
    })
    expect(regOther.status).toBe(200)
    const otherCookie = (regOther.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
    const otherId = (await regOther.json() as { id: string }).id

    const line = '他把窗打开，夜里的风就这样进来了。'
    db.upsertShelfBook(shelfBook({ bookId: 'lu-1', title: '路言七的书', category: '文学-小说' }), ownerId)
    db.upsertShelfBook(shelfBook({ bookId: 'lu-off', title: '已下架的书', category: '文学-小说' }), ownerId)
    db.markAbsentOffShelf(['lu-1'], ownerId)
    db.replaceArchiveGroups([{ name: '常读', bookIds: ['lu-1'] }], ownerId)
    db.replaceHighlights('lu-1', 1, [{ chapterUid: 1, chapterIdx: 1, title: '第一章' }], [
      { bookmarkId: 'lu-h1', chapterUid: 1, markText: line, range: '1-10' },
    ], ownerId)

    db.upsertShelfBook(shelfBook({ bookId: 'other-1', title: '别人的书', category: '历史' }), otherId)

    const me = await (await app.request('/api/auth/me')).json()
    expect(me).toEqual({
      authRequired: true,
      user: null,
      weread: { linked: false, wrName: null },
      guest: { owner: '路言七' },
    })

    const booksRes = await app.request('/api/books')
    expect(booksRes.status).toBe(200)
    const books = await booksRes.json() as { books: Array<{ bookId: string }>; archiveGroups: Array<{ name: string }> }
    expect(books.books.map((item) => item.bookId)).toEqual(['lu-1'])
    expect(books.archiveGroups.map((group) => group.name)).toEqual(['常读'])

    const detailRes = await app.request('/api/books/lu-1')
    expect(detailRes.status).toBe(200)
    expect((await detailRes.json() as { title: string }).title).toBe('路言七的书')

    expect((await app.request('/api/books/lu-off')).status).toBe(404)
    expect((await app.request('/api/books/other-1')).status).toBe(404)
    expect((await app.request('/api/books/lu-1/weread-redirect')).status).toBe(302)
    expect((await app.request('/api/books/lu-off/weread-redirect')).status).toBe(404)

    const encounterRes = await app.request('/api/encounter?count=5')
    expect(encounterRes.status).toBe(200)
    expect((await encounterRes.json() as { encounters: Array<{ bookmarkId: string }> }).encounters.map((item) => item.bookmarkId)).toEqual(['lu-h1'])

    const encounterPost = await app.request('/api/encounter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ count: 5, exclude: [] }),
    })
    expect(encounterPost.status).toBe(200)
    expect((await encounterPost.json() as { encounters: Array<{ bookmarkId: string }> }).encounters.map((item) => item.bookmarkId)).toEqual(['lu-h1'])

    const linesRes = await app.request(`/api/encounter/lines?view=category&section=${encodeURIComponent('文学')}`)
    expect(linesRes.status).toBe(200)
    expect((await linesRes.json() as { encounters: Array<{ bookmarkId: string }> }).encounters.map((item) => item.bookmarkId)).toEqual(['lu-h1'])

    const mapRes = await app.request('/api/map')
    expect(mapRes.status).toBe(200)
    expect((await mapRes.json() as { books: Array<{ bookId: string }> }).books.map((item) => item.bookId)).toEqual(['lu-1'])

    const mapQuotesRes = await app.request(`/api/map/quotes?category=${encodeURIComponent('文学-小说')}`)
    expect(mapQuotesRes.status).toBe(200)
    expect((await mapQuotesRes.json() as { quotes: Array<{ markText: string }> }).quotes[0]?.markText).toBe(line)

    // 私有与写接口在访客模式下仍返回 401
    expect((await app.request('/api/sync')).status).toBe(401)
    expect((await app.request('/api/sync', { method: 'POST' })).status).toBe(401)
    expect((await app.request('/api/key')).status).toBe(401)
    expect((await app.request('/api/share')).status).toBe(401)
    expect((await app.request('/api/books/lu-1/export')).status).toBe(401)

    // 登录后切换为自己的账号内容，不再是访客模式
    const otherMe = await (await app.request('/api/auth/me', { headers: { cookie: otherCookie } })).json()
    expect(otherMe).toMatchObject({ authRequired: true, user: { username: '其他读者' }, guest: null })
    const otherBooks = await (await app.request('/api/books', { headers: { cookie: otherCookie } })).json() as { books: Array<{ bookId: string }> }
    expect(otherBooks.books.map((item) => item.bookId)).toEqual(['other-1'])
    db.close()
  })

  it('登录用户名不同但微信读书昵称为路言七时，也能匹配为默认访客账号', async () => {
    const db = tempDb()
    const app = createApp({ db, createClient: () => fakeWeread({}), authRequired: true })
    const reg = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'lurui1997', email: 'lurui@example.com', password: 'password1' }),
    })
    const userId = (await reg.json() as { id: string }).id
    db.setWereadCookies(userId, 'wr_skey=abc', '12345', '路言七')
    db.upsertShelfBook(shelfBook({ bookId: 'wr-1', title: '昵称匹配的书' }), userId)

    const me = await (await app.request('/api/auth/me')).json() as { guest: { owner: string } | null }
    expect(me.guest).toEqual({ owner: '路言七' })
    const books = await (await app.request('/api/books')).json() as { books: Array<{ bookId: string }> }
    expect(books.books.map((item) => item.bookId)).toEqual(['wr-1'])

    // 显式关闭 guestAccount 时回到必须登录
    const strictApp = createApp({ db, createClient: () => fakeWeread({}), authRequired: true, guestAccount: '' })
    expect((await strictApp.request('/api/books')).status).toBe(401)
    expect((await (await strictApp.request('/api/auth/me')).json()).guest).toBeNull()
    db.close()
  })

  it('回顾和手册接口已下线', async () => {
    const db = tempDb()
    const app = createApp({ db, createClient: () => fakeWeread({}) })
    expect((await app.request('/api/review')).status).toBe(404)
    expect((await app.request('/api/handbook')).status).toBe(404)
    expect((await app.request('/api/handbook/books?q=a')).status).toBe(404)
    db.close()
  })
})

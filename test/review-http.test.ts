import { describe, expect, it } from 'vitest'
import { createApp } from '../src/server/app'
import type { AppDatabase } from '../src/server/db'
import { fakeWeread, tempDb } from './helpers'

function seed(
  db: AppDatabase,
  book: {
    bookId: string
    title: string
    readUpdateTime: number | null
    category?: string | null
    highlights?: Array<{ bookmarkId: string; markText: string; chapterIdx?: number }>
  },
  userId?: string,
) {
  db.upsertShelfBook({
    bookId: book.bookId,
    title: book.title,
    author: '作者',
    cover: '',
    readUpdateTime: book.readUpdateTime,
    category: book.category ?? null,
    finishReading: false,
  }, userId)
  const highlights = book.highlights ?? []
  if (highlights.length === 0) return
  const chapters = highlights.map((item, index) => ({
    chapterUid: index + 1,
    chapterIdx: item.chapterIdx ?? index + 1,
    title: `第${index + 1}章`,
  }))
  db.replaceHighlights(book.bookId, highlights.length, chapters, highlights.map((item, index) => ({
    bookmarkId: item.bookmarkId,
    chapterUid: index + 1,
    markText: item.markText,
    range: null,
  })), userId)
}

const in2026 = Math.floor(Date.parse('2026-06-15T04:00:00Z') / 1000)
const in2025 = Math.floor(Date.parse('2025-06-15T04:00:00Z') / 1000)
const newYear = Math.floor(Date.parse('2025-12-31T16:00:00Z') / 1000)
const best = '夜深的时候他把窗打开，让外面的风慢慢走进来。'
const alt = '她把信收回抽屉，没有再提起这件事。'
const kept = '海面忽然静了下来，灯塔却还亮着。'

type ReviewBook = {
  bookId: string
  candidates: Array<{ bookmarkId: string; markText: string }>
}

type ReviewPayload = {
  year: number
  years: number[]
  rule: string
  withoutSentence: number
  themes: Array<{ label: string; books: ReviewBook[] }>
  drafts: Array<{ id: string; theme: string }>
}

describe('年度回顾接口', () => {
  it('开启登录后未登录不能读，登录后也看不到别人的书', async () => {
    const db = tempDb()
    const app = createApp({ db, createClient: () => fakeWeread({}), authRequired: true })
    expect((await app.request('/api/review')).status).toBe(401)

    const registered = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'reader', email: 'a@b.co', password: 'password1' }),
    })
    const owner = await registered.json() as { id: string }
    const cookie = registered.headers.get('set-cookie')?.split(';')[0] ?? ''
    seed(db, {
      bookId: 'secret',
      title: '私书',
      readUpdateTime: in2026,
      category: '文学-小说',
      highlights: [{ bookmarkId: 'secret-1', markText: '这本私书里的句子不该被看见。' }],
    }, owner.id)

    const other = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'other', email: 'c@b.co', password: 'password1' }),
    })
    const otherCookie = other.headers.get('set-cookie')?.split(';')[0] ?? ''
    const hidden = await app.request('/api/review?year=2026', { headers: { cookie: otherCookie } })
    expect(hidden.status).toBe(200)
    expect(await hidden.text()).not.toContain('这本私书里的句子不该被看见')

    const mine = await app.request('/api/review?year=2026', { headers: { cookie } })
    expect(mine.status).toBe(200)
    expect(await mine.text()).toContain('这本私书里的句子不该被看见')
    db.close()
  })

  it('按上海年圈定书，每本建议一句，草稿沿用划线的引用格式', async () => {
    const db = tempDb()
    seed(db, {
      bookId: 'a',
      title: '窗边',
      readUpdateTime: in2026,
      category: '文学-小说',
      highlights: [
        { bookmarkId: 'a-short', markText: alt, chapterIdx: 1 },
        { bookmarkId: 'a-best', markText: best, chapterIdx: 9 },
        { bookmarkId: 'a-fragment', markText: '他把窗打开，夜里的风进来' },
      ],
    })
    seed(db, {
      bookId: 'b',
      title: '灯塔',
      readUpdateTime: in2026,
      category: '历史-中国',
      highlights: [{ bookmarkId: 'b-1', markText: kept }],
    })
    seed(db, {
      bookId: 'h',
      title: '元旦',
      readUpdateTime: newYear,
      category: '文学-随笔',
      highlights: [{ bookmarkId: 'h-1', markText: '元旦这天他把书又翻开了一页。' }],
    })
    seed(db, {
      bookId: 'c',
      title: '旧年之书',
      readUpdateTime: in2025,
      category: '文学-小说',
      highlights: [{ bookmarkId: 'c-1', markText: '去年的句子独自留在旧年里。' }],
    })
    seed(db, { bookId: 'd', title: '没有划线', readUpdateTime: in2026, category: '文学-小说' })
    seed(db, {
      bookId: 'e',
      title: '太短',
      readUpdateTime: in2026,
      highlights: [{ bookmarkId: 'e-1', markText: '好。' }],
    })
    seed(db, {
      bookId: 'f',
      title: '没有时间',
      readUpdateTime: null,
      highlights: [{ bookmarkId: 'f-1', markText: '无时间句子独自停在这里。' }],
    })
    seed(db, {
      bookId: 'g',
      title: '下架',
      readUpdateTime: in2026,
      highlights: [{ bookmarkId: 'g-1', markText: '下架之后这句话不该再出现。' }],
    })
    db.markAbsentOffShelf(['a', 'b', 'h', 'c', 'd', 'e', 'f'])

    const app = createApp({
      db,
      createClient: () => fakeWeread({}),
      now: () => new Date('2025-12-31T16:30:00Z'),
    })
    const response = await app.request('/api/review')
    expect(response.status).toBe(200)
    const body = await response.json() as ReviewPayload
    expect(body.year).toBe(2026)
    expect(body.years).toEqual([2026, 2025])
    expect(body.rule).toContain('上海')
    expect(body.withoutSentence).toBe(2)
    const books = body.themes.flatMap((theme) => theme.books)
    expect(books.map((book) => book.bookId).sort()).toEqual(['a', 'b', 'h'])
    expect(books.find((book) => book.bookId === 'a')?.candidates.map((item) => item.bookmarkId)).toEqual(['a-best', 'a-short'])
    expect(body.themes.map((theme) => theme.label)).toContain('文学')
    const text = JSON.stringify(body)
    expect(text).not.toContain('旧年里')
    expect(text).not.toContain('无时间')
    expect(text).not.toContain('下架之后')
    expect(text).not.toContain('他把窗打开，夜里的风进来')

    const rejected = await app.request('/api/review/drafts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        year: 2026,
        theme: '文学',
        commentary: '今年我把步子放慢。',
        quotes: [
          { bookId: 'a', bookmarkId: 'a-best' },
          { bookId: 'c', bookmarkId: 'c-1' },
        ],
      }),
    })
    expect(rejected.status).toBe(400)

    const created = await app.request('/api/review/drafts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        year: 2026,
        theme: '文学',
        commentary: '今年我把步子放慢。',
        quotes: [
          { bookId: 'a', bookmarkId: 'a-best' },
          { bookId: 'a', bookmarkId: 'a-short' },
          { bookId: 'b', bookmarkId: 'b-1' },
        ],
      }),
    })
    expect(created.status).toBe(200)
    const draft = await created.json() as { draft: { id: string; body: string; short: string } }
    expect(draft.draft.body).toBe(
      ['今年我把步子放慢。', `${best}\n\n——《窗边》`, `${kept}\n\n——《灯塔》`].join('\n\n'),
    )
    expect(draft.draft.body).not.toContain(alt)
    expect(draft.draft.short).toContain('——《窗边》')
    expect(draft.draft.short).not.toContain('灯塔')

    const extra = await app.request('/api/review/drafts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        year: 2026,
        theme: ' 文学 ',
        commentary: '再留一句。',
        quotes: [
          { bookId: 'a', bookmarkId: 'a-best' },
          { bookId: 'a', bookmarkId: 'a-short', extra: true },
        ],
      }),
    })
    const extraDraft = await extra.json() as { draft: { body: string; theme: string } }
    expect(extra.status).toBe(200)
    expect(extraDraft.draft.theme).toBe('文学')
    expect(extraDraft.draft.body).toContain(alt)
    expect(extraDraft.draft.body).toContain('——《窗边》')

    const saved = await app.request(`/api/review/drafts/${draft.draft.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        theme: '文学',
        commentary: '今年我把步子放慢。',
        body: '我改过的正文。\n\n一句。\n\n——《窗边》',
      }),
    })
    expect(saved.status).toBe(200)
    const edited = await saved.json() as { draft: { body: string; short: string } }
    expect(edited.draft.body).toBe('我改过的正文。\n\n一句。\n\n——《窗边》')
    expect(edited.draft.short).toContain(`${best}\n\n——《窗边》`)

    const custom = await app.request('/api/review/drafts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        year: 2026,
        theme: '文学',
        commentary: '评语',
        body: '手改过的全文。\n\n一句。\n\n——《窗边》',
        quotes: [{ bookId: 'a', bookmarkId: 'a-best' }],
      }),
    })
    expect(custom.status).toBe(200)
    expect((await custom.json() as { draft: { body: string } }).draft.body).toBe('手改过的全文。\n\n一句。\n\n——《窗边》')

    const again = await app.request('/api/review?year=2026')
    const listed = await again.json() as ReviewPayload
    expect(listed.drafts.map((item) => item.theme)).toContain('文学')
    db.close()
  })
})

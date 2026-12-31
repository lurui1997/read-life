import { isStandaloneSentence } from './encounter'

export const REVIEW_TIME_ZONE = 'Asia/Shanghai'
export const SENTENCE_TARGET = 36
export const MOMENTS_COMMENTARY_LIMIT = 80

export const YEAR_RULE =
  '划线本身没有创建时间。这一年按书架上的最近阅读时间，取上海时区的公历年，来圈定书，再从这些书里选能单独成句的划线。没有阅读时间的书不进入任何一年。书若在这一年又被翻开，更早的划线也会出现。'

export type ReviewLine = {
  bookmarkId: string
  bookId: string
  title: string
  author: string
  category: string | null
  chapterUid: number
  chapterIdx: number
  markText: string
  readUpdateTime: number | null
}

export type ReviewCandidate = {
  bookmarkId: string
  chapterUid: number
  markText: string
}

export type ReviewBook = {
  bookId: string
  title: string
  author: string
  theme: string
  readUpdateTime: number
  candidates: ReviewCandidate[]
}

export type ReviewThemeGroup = {
  key: string
  label: string
  books: ReviewBook[]
}

export type ReviewQuote = {
  bookId: string
  bookmarkId: string
  markText: string
  title: string
  extra?: boolean
}

export function calendarYear(date: Date, timeZone = REVIEW_TIME_ZONE): number {
  const year = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric' })
    .formatToParts(date)
    .find((part) => part.type === 'year')?.value
  const value = Number(year)
  if (!Number.isInteger(value)) throw new Error('无法读取年份')
  return value
}

export function unixCalendarYear(unixSeconds: number | null | undefined, timeZone = REVIEW_TIME_ZONE): number | null {
  if (unixSeconds == null || !Number.isFinite(unixSeconds) || unixSeconds <= 0) return null
  const date = new Date(unixSeconds * 1000)
  // Finite timestamps beyond the Date range (about 8.64e12 seconds) would throw RangeError.
  if (Number.isNaN(date.getTime())) return null
  return calendarYear(date, timeZone)
}

export function reviewThemeKey(category: string | null | undefined): string {
  const trimmed = category?.trim() ?? ''
  if (!trimmed) return '未分类'
  const head = trimmed.split('-')[0]?.trim()
  return head || '未分类'
}

export function reviewYears(times: Array<number | null | undefined>, now: Date): number[] {
  const years = new Set<number>([calendarYear(now)])
  for (const time of times) {
    const year = unixCalendarYear(time)
    if (year != null) years.add(year)
  }
  return [...years].sort((left, right) => right - left)
}

export function scopeReview(lines: ReviewLine[], year: number): { themes: ReviewThemeGroup[]; withoutSentence: number } {
  const byBook = new Map<string, ReviewLine[]>()
  for (const line of lines) {
    if (unixCalendarYear(line.readUpdateTime) !== year) continue
    const group = byBook.get(line.bookId) ?? []
    group.push(line)
    byBook.set(line.bookId, group)
  }

  const books: ReviewBook[] = []
  let withoutSentence = 0
  for (const [bookId, group] of byBook) {
    const head = group[0]
    if (!head) continue
    const candidates = rankCandidates(group)
    if (candidates.length === 0) {
      withoutSentence += 1
      continue
    }
    const readUpdateTime = group.reduce((latest, line) => Math.max(latest, line.readUpdateTime ?? 0), 0)
    books.push({
      bookId,
      title: head.title,
      author: head.author,
      theme: reviewThemeKey(head.category),
      readUpdateTime,
      candidates,
    })
  }
  books.sort((left, right) => right.readUpdateTime - left.readUpdateTime
    || left.title.localeCompare(right.title, 'zh-CN')
    || left.bookId.localeCompare(right.bookId))

  const buckets = new Map<string, ReviewBook[]>()
  for (const book of books) {
    const bucket = buckets.get(book.theme) ?? []
    bucket.push(book)
    buckets.set(book.theme, bucket)
  }
  const themes = [...buckets.entries()]
    .map(([key, group]) => ({ key, label: key, books: group }))
    .sort((left, right) => right.books.length - left.books.length || left.label.localeCompare(right.label, 'zh-CN'))
  return { themes, withoutSentence }
}

export function defaultPicks(themes: ReviewThemeGroup[]): Record<string, string[]> {
  const picks: Record<string, string[]> = {}
  for (const theme of themes) {
    for (const book of theme.books) {
      const first = book.candidates[0]
      if (first) picks[book.bookId] = [first.bookmarkId]
    }
  }
  return picks
}

export function cyclePrimary(candidates: Array<{ bookmarkId: string }>, picked: string[]): string[] {
  if (candidates.length === 0 || picked.length === 0) return picked
  const extras = new Set(picked.slice(1))
  const start = candidates.findIndex((item) => item.bookmarkId === picked[0])
  const origin = start < 0 ? 0 : start
  for (let step = 1; step <= candidates.length; step += 1) {
    const next = candidates[(origin + step) % candidates.length]
    if (!next || extras.has(next.bookmarkId) || next.bookmarkId === picked[0]) continue
    return [next.bookmarkId, ...picked.slice(1)]
  }
  return picked
}

export function addExtraSentence(candidates: Array<{ bookmarkId: string }>, picked: string[]): string[] {
  const used = new Set(picked)
  const next = candidates.find((item) => !used.has(item.bookmarkId))
  if (!next) return picked
  return [...picked, next.bookmarkId]
}

export function selectDraftQuotes<T extends { bookId: string; extra?: boolean }>(items: T[]): T[] {
  const seen = new Set<string>()
  const chosen: T[] = []
  for (const item of items) {
    if (seen.has(item.bookId) && item.extra !== true) continue
    seen.add(item.bookId)
    chosen.push(item)
  }
  return chosen
}

export function quotesFromPicks(
  themes: ReviewThemeGroup[],
  themeKey: string,
  picks: Record<string, string[]>,
  dropped: readonly string[],
): ReviewQuote[] {
  const theme = themes.find((item) => item.key === themeKey)
  if (!theme) return []
  const droppedSet = new Set(dropped)
  const quotes: ReviewQuote[] = []
  for (const book of theme.books) {
    if (droppedSet.has(book.bookId)) continue
    const ids = picks[book.bookId] ?? []
    ids.forEach((bookmarkId, index) => {
      const candidate = book.candidates.find((item) => item.bookmarkId === bookmarkId)
      if (!candidate) return
      quotes.push({
        bookId: book.bookId,
        bookmarkId,
        markText: candidate.markText,
        title: book.title,
        extra: index > 0,
      })
    })
  }
  return quotes
}

export function quotedBookTitle(title: string): string {
  const trimmed = title.trim()
  if (!trimmed) return '《未命名》'
  if (trimmed.startsWith('《') && trimmed.endsWith('》')) return trimmed
  return `《${trimmed}》`
}

export function formatQuoteBlock(markText: string, title: string): string {
  const quote = markText.replace(/\r\n/g, '\n').trim()
  return `${quote}\n\n——${quotedBookTitle(title)}`
}

export function composeReviewArticle(commentary: string, quotes: Array<{ markText: string; title: string }>): string {
  const parts: string[] = []
  const own = commentary.replace(/\r\n/g, '\n').trim()
  if (own) parts.push(own)
  for (const quote of quotes) {
    const text = quote.markText.replace(/\r\n/g, '\n').trim()
    if (!text) continue
    parts.push(formatQuoteBlock(text, quote.title))
  }
  return parts.join('\n\n')
}

export function shortenReview(commentary: string, quotes: Array<{ markText: string; title: string }>): string {
  const own = commentary.replace(/\r\n/g, '\n').trim()
  const chars = [...own]
  const clipped = chars.length > MOMENTS_COMMENTARY_LIMIT
    ? `${chars.slice(0, MOMENTS_COMMENTARY_LIMIT).join('')}…`
    : own
  const first = quotes.find((quote) => quote.markText.replace(/\r\n/g, '\n').trim())
  if (!first) return clipped
  const block = formatQuoteBlock(first.markText, first.title)
  if (!clipped) return block
  return `${clipped}\n\n${block}`
}

export function reviewCopies(
  commentary: string,
  quotes: Array<{ markText: string; title: string }>,
  body?: string,
): { full: string; short: string } {
  const edited = body?.replace(/\r\n/g, '\n').trim() ?? ''
  return {
    full: edited || composeReviewArticle(commentary, quotes),
    short: shortenReview(commentary, quotes),
  }
}

function rankCandidates(lines: ReviewLine[]): ReviewCandidate[] {
  return lines
    .filter((line) => isStandaloneSentence(line.markText))
    .map((line) => {
      const markText = line.markText.trim()
      return {
        bookmarkId: line.bookmarkId,
        chapterUid: line.chapterUid,
        markText,
        chapterIdx: line.chapterIdx,
        distance: Math.abs([...markText].length - SENTENCE_TARGET),
      }
    })
    .sort((left, right) => left.distance - right.distance
      || left.chapterIdx - right.chapterIdx
      || left.bookmarkId.localeCompare(right.bookmarkId))
    .map(({ bookmarkId, chapterUid, markText }) => ({ bookmarkId, chapterUid, markText }))
}

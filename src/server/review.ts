import type { AppDatabase } from './db'
import {
  composeReviewArticle,
  reviewYears,
  scopeReview,
  selectDraftQuotes,
  shortenReview,
  unixCalendarYear,
  YEAR_RULE,
  REVIEW_TIME_ZONE,
  type ReviewThemeGroup,
} from '../shared/review'
import type { ReviewDraftRecord, ReviewDraftSummary, ReviewQuoteRecord } from './review-db'

const THEME_LIMIT = 40
const COMMENTARY_LIMIT = 4000
const BODY_LIMIT = 20000
const QUOTE_LIMIT = 40

export type ReviewBoard = {
  year: number
  years: number[]
  timeZone: string
  rule: string
  themes: ReviewThemeGroup[]
  withoutSentence: number
  drafts: ReviewDraftSummary[]
}

export type ReviewDraftView = ReviewDraftRecord & { short: string }

type QuoteInput = {
  bookId: string
  bookmarkId: string
  extra?: boolean
}

export type NewDraftInput = {
  year: number
  theme: string
  commentary: string
  body?: string
  quotes: QuoteInput[]
}

export type DraftEditInput = {
  theme: string
  commentary: string
  body: string
  quotes?: QuoteInput[]
}

export function reviewBoard(db: AppDatabase, userId: string | undefined, year: number, now: Date): ReviewBoard {
  const shelf = db.listReviewShelf(userId)
  const scoped = scopeReview(db.listReviewLines(userId), year)
  const kept = new Set(scoped.themes.flatMap((theme) => theme.books.map((book) => book.bookId)))
  const withoutSentence = shelf.filter((book) => unixCalendarYear(book.readUpdateTime) === year && !kept.has(book.bookId)).length
  return {
    year,
    years: reviewYears(shelf.map((book) => book.readUpdateTime), now),
    timeZone: REVIEW_TIME_ZONE,
    rule: YEAR_RULE,
    themes: scoped.themes,
    withoutSentence,
    drafts: db.listReviewDrafts(userId),
  }
}

export function presentDraft(draft: ReviewDraftRecord): ReviewDraftView {
  return { ...draft, short: shortenReview(draft.commentary, draft.quotes) }
}

export function readNewDraft(value: unknown): NewDraftInput | { error: string } {
  if (!value || typeof value !== 'object') return { error: '草稿没有写完' }
  const body = value as Record<string, unknown>
  const year = body.year
  if (typeof year !== 'number' || !Number.isInteger(year) || year < 1970 || year > 2100) return { error: '没有这一年' }
  const theme = readTheme(body.theme)
  if (typeof theme !== 'string') return theme
  const commentary = readCommentary(body.commentary)
  if (typeof commentary !== 'string') return commentary
  const quotes = readQuotes(body.quotes)
  if (!Array.isArray(quotes)) return quotes
  if (body.body != null && typeof body.body !== 'string') return { error: '正文还空着' }
  const prose = typeof body.body === 'string' ? body.body.replace(/\r\n/g, '\n').trim() : ''
  if ([...prose].length > BODY_LIMIT) return { error: '正文太长了' }
  return { year, theme, commentary, quotes, body: prose || undefined }
}

export function readDraftEdit(value: unknown): DraftEditInput | { error: string } {
  if (!value || typeof value !== 'object') return { error: '草稿没有写完' }
  const body = value as Record<string, unknown>
  const theme = readTheme(body.theme)
  if (typeof theme !== 'string') return theme
  const commentary = readCommentary(body.commentary)
  if (typeof commentary !== 'string') return commentary
  if (typeof body.body !== 'string') return { error: '正文还空着' }
  const prose = body.body.replace(/\r\n/g, '\n').trim()
  if (!prose) return { error: '正文还空着' }
  if ([...prose].length > BODY_LIMIT) return { error: '正文太长了' }
  if (body.quotes == null) return { theme, commentary, body: prose }
  const quotes = readQuotes(body.quotes)
  if (!Array.isArray(quotes)) return quotes
  return { theme, commentary, body: prose, quotes }
}

export function createReviewDraft(db: AppDatabase, userId: string | undefined, input: NewDraftInput): ReviewDraftView | { error: string } {
  const quotes = resolveQuotes(db, userId, input.year, input.quotes)
  if ('error' in quotes) return quotes
  const record = db.createReviewDraft({
    year: input.year,
    theme: input.theme,
    commentary: input.commentary,
    body: input.body || composeReviewArticle(input.commentary, quotes),
    quotes,
  }, userId)
  return presentDraft(record)
}

export function editReviewDraft(
  db: AppDatabase,
  userId: string | undefined,
  draftId: string,
  input: DraftEditInput,
): ReviewDraftView | { error: string } | null {
  const existing = db.getReviewDraft(draftId, userId)
  if (!existing) return null
  const quotes = input.quotes ? resolveQuotes(db, userId, existing.year, input.quotes) : existing.quotes
  if ('error' in quotes) return quotes
  const saved = db.updateReviewDraft(draftId, { theme: input.theme, commentary: input.commentary, body: input.body, quotes }, userId)
  return saved ? presentDraft(saved) : null
}

function resolveQuotes(
  db: AppDatabase,
  userId: string | undefined,
  year: number,
  input: QuoteInput[],
): ReviewQuoteRecord[] | { error: string } {
  const chosen = selectDraftQuotes(input).filter((quote, index, all) => all.findIndex((item) => item.bookmarkId === quote.bookmarkId) === index)
  if (chosen.length === 0) return { error: '先留下至少一句' }
  if (chosen.length > QUOTE_LIMIT) return { error: '一次留下的句子太多了' }
  const quotes: ReviewQuoteRecord[] = []
  for (const quote of chosen) {
    const stored = db.findReviewHighlight(quote.bookmarkId, userId)
    if (!stored || !stored.onShelf) return { error: '找不到这句划线' }
    if (stored.bookId !== quote.bookId) return { error: '这句划线不属于这本书' }
    if (unixCalendarYear(stored.readUpdateTime) !== year) return { error: '这本书不在这一年' }
    const markText = stored.markText.replace(/\r\n/g, '\n').trim()
    if (!markText) return { error: '这句划线是空的' }
    quotes.push({ bookId: stored.bookId, bookmarkId: quote.bookmarkId, markText, title: stored.title })
  }
  return quotes
}

function readTheme(value: unknown): string | { error: string } {
  if (typeof value !== 'string') return { error: '先写一个主题' }
  const theme = value.trim()
  if (!theme) return { error: '先写一个主题' }
  if ([...theme].length > THEME_LIMIT) return { error: '主题太长了' }
  return theme
}

function readCommentary(value: unknown): string | { error: string } {
  if (typeof value !== 'string') return { error: '评语还空着' }
  const commentary = value.replace(/\r\n/g, '\n').trim()
  if ([...commentary].length > COMMENTARY_LIMIT) return { error: '评语太长了' }
  return commentary
}

function readQuotes(value: unknown): QuoteInput[] | { error: string } {
  if (!Array.isArray(value)) return { error: '先留下至少一句' }
  if (value.length > QUOTE_LIMIT) return { error: '一次留下的句子太多了' }
  const quotes: QuoteInput[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') return { error: '句子没有指明出处' }
    const row = item as Record<string, unknown>
    if (typeof row.bookId !== 'string' || typeof row.bookmarkId !== 'string' || !row.bookId || !row.bookmarkId) {
      return { error: '句子没有指明出处' }
    }
    quotes.push({ bookId: row.bookId, bookmarkId: row.bookmarkId, extra: row.extra === true })
  }
  return quotes
}

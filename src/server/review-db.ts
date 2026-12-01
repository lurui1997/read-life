import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import type { ReviewLine } from '../shared/review'

export type ReviewShelfBook = {
  bookId: string
  readUpdateTime: number | null
}

export type ReviewHighlightRef = {
  bookId: string
  markText: string
  title: string
  readUpdateTime: number | null
  onShelf: boolean
}

export type ReviewQuoteRecord = {
  bookId: string
  bookmarkId: string
  markText: string
  title: string
}

export type ReviewDraftSummary = {
  id: string
  year: number
  theme: string
  updatedAt: string
}

export type ReviewDraftRecord = ReviewDraftSummary & {
  commentary: string
  body: string
  quotes: ReviewQuoteRecord[]
  createdAt: string
}

export function createReviewStore(sqlite: Database.Database, uid: (userId?: string) => string) {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS review_drafts (
      user_id TEXT NOT NULL,
      draft_id TEXT NOT NULL,
      year INTEGER NOT NULL,
      theme TEXT NOT NULL,
      commentary TEXT NOT NULL,
      body TEXT NOT NULL,
      quotes_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, draft_id)
    );
  `)

  return {
    listReviewShelf(userId?: string): ReviewShelfBook[] {
      return sqlite.prepare(`
        SELECT book_id AS bookId, read_update_time AS readUpdateTime
        FROM books
        WHERE user_id = ? AND on_shelf = 1
      `).all(uid(userId)) as ReviewShelfBook[]
    },
    listReviewLines(userId?: string): ReviewLine[] {
      const rows = sqlite.prepare(`
        SELECT h.bookmark_id AS bookmarkId,
               h.book_id AS bookId,
               b.title AS title,
               b.author AS author,
               b.category AS category,
               h.chapter_uid AS chapterUid,
               COALESCE(c.chapter_idx, 0) AS chapterIdx,
               h.mark_text AS markText,
               b.read_update_time AS readUpdateTime
        FROM highlights h
        JOIN books b ON b.user_id = h.user_id AND b.book_id = h.book_id
        LEFT JOIN chapters c
          ON c.user_id = h.user_id AND c.book_id = h.book_id AND c.chapter_uid = h.chapter_uid
        WHERE h.user_id = ? AND b.on_shelf = 1
      `).all(uid(userId)) as ReviewLine[]
      return rows
    },
    findReviewHighlight(bookmarkId: string, userId?: string): ReviewHighlightRef | null {
      const row = sqlite.prepare(`
        SELECT h.book_id AS bookId,
               h.mark_text AS markText,
               b.title AS title,
               b.read_update_time AS readUpdateTime,
               b.on_shelf AS onShelf
        FROM highlights h
        JOIN books b ON b.user_id = h.user_id AND b.book_id = h.book_id
        WHERE h.user_id = ? AND h.bookmark_id = ?
      `).get(uid(userId), bookmarkId) as {
        bookId: string
        markText: string
        title: string
        readUpdateTime: number | null
        onShelf: number
      } | undefined
      if (!row) return null
      return { ...row, onShelf: row.onShelf === 1 }
    },
    listReviewDrafts(userId?: string): ReviewDraftSummary[] {
      return sqlite.prepare(`
        SELECT draft_id AS id, year, theme, updated_at AS updatedAt
        FROM review_drafts
        WHERE user_id = ?
        ORDER BY updated_at DESC, draft_id DESC
      `).all(uid(userId)) as ReviewDraftSummary[]
    },
    getReviewDraft(draftId: string, userId?: string): ReviewDraftRecord | null {
      const row = sqlite.prepare(`
        SELECT draft_id AS id, year, theme, commentary, body, quotes_json AS quotesJson,
               created_at AS createdAt, updated_at AS updatedAt
        FROM review_drafts
        WHERE user_id = ? AND draft_id = ?
      `).get(uid(userId), draftId) as {
        id: string
        year: number
        theme: string
        commentary: string
        body: string
        quotesJson: string
        createdAt: string
        updatedAt: string
      } | undefined
      if (!row) return null
      return {
        id: row.id,
        year: row.year,
        theme: row.theme,
        commentary: row.commentary,
        body: row.body,
        quotes: parseQuotes(row.quotesJson),
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      }
    },
    createReviewDraft(
      draft: Omit<ReviewDraftRecord, 'id' | 'createdAt' | 'updatedAt'>,
      userId?: string,
    ): ReviewDraftRecord {
      const id = randomUUID()
      const now = new Date().toISOString()
      sqlite.prepare(`
        INSERT INTO review_drafts (
          user_id, draft_id, year, theme, commentary, body, quotes_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(uid(userId), id, draft.year, draft.theme, draft.commentary, draft.body, JSON.stringify(draft.quotes), now, now)
      return { ...draft, id, createdAt: now, updatedAt: now }
    },
    updateReviewDraft(
      draftId: string,
      patch: { theme: string; commentary: string; body: string; quotes: ReviewQuoteRecord[] },
      userId?: string,
    ): ReviewDraftRecord | null {
      const now = new Date().toISOString()
      const result = sqlite.prepare(`
        UPDATE review_drafts
        SET theme = ?, commentary = ?, body = ?, quotes_json = ?, updated_at = ?
        WHERE user_id = ? AND draft_id = ?
      `).run(patch.theme, patch.commentary, patch.body, JSON.stringify(patch.quotes), now, uid(userId), draftId)
      if (result.changes === 0) return null
      return this.getReviewDraft(draftId, userId)
    },
    deleteReviewDraft(draftId: string, userId?: string): boolean {
      const result = sqlite.prepare('DELETE FROM review_drafts WHERE user_id = ? AND draft_id = ?').run(uid(userId), draftId)
      return result.changes > 0
    },
  }
}

function parseQuotes(raw: string): ReviewQuoteRecord[] {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.flatMap((item) => {
      if (!item || typeof item !== 'object') return []
      const row = item as Record<string, unknown>
      if (typeof row.bookId !== 'string' || typeof row.bookmarkId !== 'string') return []
      if (typeof row.markText !== 'string' || typeof row.title !== 'string') return []
      return [{ bookId: row.bookId, bookmarkId: row.bookmarkId, markText: row.markText, title: row.title }]
    })
  } catch {
    return []
  }
}

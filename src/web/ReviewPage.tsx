import { useEffect, useRef, useState } from 'react'
import { encounterHref } from '../shared/encounter'
import {
  addExtraSentence,
  composeReviewArticle,
  cyclePrimary,
  defaultPicks,
  quotesFromPicks,
  quotedBookTitle,
  reviewCopies,
  type ReviewThemeGroup,
} from '../shared/review'
import {
  deleteReviewDraft,
  getReview,
  getReviewDraft,
  saveReviewDraft,
  updateReviewDraft,
  type ReviewBoard,
} from './api'
import { copyPlainText } from './CopyHighlightButton'

type ReviewScreenProps = {
  board: ReviewBoard
  themeKey: string | null
  picks: Record<string, string[]>
  dropped: string[]
  themeName: string
  commentary: string
  body: string
  draftId: string | null
  error: string
  status: string
  pending: boolean
  onYear: (year: number) => void
  onTheme: (key: string) => void
  onCycle: (bookId: string) => void
  onAdd: (bookId: string) => void
  onDrop: (bookId: string) => void
  onRestore: (bookId: string) => void
  onRemoveExtra: (bookId: string, bookmarkId: string) => void
  onThemeName: (value: string) => void
  onCommentary: (value: string) => void
  onBody: (value: string) => void
  onCompose: () => void
  onSave: () => void
  onCopy: (kind: 'full' | 'short') => void
  onOpenDraft: (id: string) => void
  onDeleteDraft: (id: string) => void
}

export function ReviewPage({ libraryVersion }: { libraryVersion: number }) {
  const [year, setYear] = useState<number | null>(null)
  const [board, setBoard] = useState<ReviewBoard | null>(null)
  const [themeKey, setThemeKey] = useState<string | null>(null)
  const [picks, setPicks] = useState<Record<string, string[]>>({})
  const [dropped, setDropped] = useState<string[]>([])
  const [themeName, setThemeName] = useState('')
  const [commentary, setCommentary] = useState('')
  const [body, setBody] = useState('')
  const [draftId, setDraftId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [pending, setPending] = useState(false)
  const resetOnLoad = useRef(false)
  const hold = useRef(false)
  const ticket = useRef(0)

  useEffect(() => {
    const mine = ++ticket.current
    const holdEditor = hold.current
    const reset = resetOnLoad.current
    hold.current = false
    resetOnLoad.current = false
    void getReview(year).then((next) => {
      if (mine !== ticket.current) return
      setBoard(next)
      setError('')
      if (holdEditor) {
        if (year !== next.year) setYear(next.year)
        return
      }
      if (reset || year == null || year !== next.year) {
        setPicks(defaultPicks(next.themes))
        setDropped([])
        setThemeKey(next.themes[0]?.key ?? null)
        setThemeName(next.themes[0]?.label ?? '')
        setCommentary('')
        setBody('')
        setDraftId(null)
      } else {
        setPicks((current) => mergePicks(current, next.themes))
      }
      if (year !== next.year) setYear(next.year)
    }).catch((cause: unknown) => {
      if (mine === ticket.current) setError(cause instanceof Error ? cause.message : '回顾没有打开')
    })
  }, [year, libraryVersion])

  useEffect(() => {
    if (!status) return
    const timer = window.setTimeout(() => setStatus(''), 1600)
    return () => window.clearTimeout(timer)
  }, [status])

  function chooseYear(next: number) {
    if (next === year) return
    resetOnLoad.current = true
    setYear(next)
  }

  function chooseTheme(key: string) {
    setThemeKey(key)
    const label = board?.themes.find((theme) => theme.key === key)?.label ?? key
    setThemeName(label)
  }

  function currentQuotes() {
    if (!board || !themeKey) return []
    return quotesFromPicks(board.themes, themeKey, picks, dropped)
  }

  async function openDraft(id: string) {
    setError('')
    try {
      const { draft } = await getReviewDraft(id)
      const nextBoard = board && board.year === draft.year ? board : await getReview(draft.year)
      hold.current = true
      if (year !== draft.year) setYear(draft.year)
      setBoard(nextBoard)
      setDraftId(draft.id)
      setThemeName(draft.theme)
      setCommentary(draft.commentary)
      setBody(draft.body)
      const theme = nextBoard.themes.find((item) => item.key === draft.theme)
        ?? nextBoard.themes.find((item) => item.books.some((book) => draft.quotes.some((quote) => quote.bookId === book.bookId)))
      setThemeKey(theme?.key ?? nextBoard.themes[0]?.key ?? null)
      const nextPicks = defaultPicks(nextBoard.themes)
      const byBook = new Map<string, string[]>()
      for (const quote of draft.quotes) {
        const list = byBook.get(quote.bookId) ?? []
        list.push(quote.bookmarkId)
        byBook.set(quote.bookId, list)
      }
      for (const [bookId, ids] of byBook) {
        const book = findBook(nextBoard.themes, bookId)
        if (!book) continue
        const valid = ids.filter((bookmarkId) => book.candidates.some((item) => item.bookmarkId === bookmarkId))
        if (valid.length > 0) nextPicks[bookId] = valid
      }
      const nextDropped = theme
        ? theme.books.filter((book) => !byBook.has(book.bookId)).map((book) => book.bookId)
        : []
      setPicks(nextPicks)
      setDropped(nextDropped)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '草稿没有打开')
    }
  }

  async function save() {
    if (!board || !themeKey || pending) return
    const quotes = currentQuotes()
    if (quotes.length === 0) {
      setError('先留下至少一句')
      return
    }
    const theme = themeName.trim() || themeKey
    const article = body.trim() || composeReviewArticle(commentary, quotes)
    setPending(true)
    setError('')
    try {
      const quotePayload = quotes.map((quote) => ({ bookId: quote.bookId, bookmarkId: quote.bookmarkId, extra: quote.extra === true }))
      const saved = draftId
        ? await updateReviewDraft(draftId, { theme, commentary, body: article, quotes: quotePayload })
        : await saveReviewDraft({
          year: board.year,
          theme,
          commentary,
          body: article,
          quotes: quotes.map((quote) => ({ bookId: quote.bookId, bookmarkId: quote.bookmarkId, extra: quote.extra === true })),
        })
      setDraftId(saved.draft.id)
      setThemeName(saved.draft.theme)
      setBody(saved.draft.body)
      setBoard((current) => current ? { ...current, drafts: rememberDraft(current.drafts, saved.draft) } : current)
      setStatus('已保存')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '草稿没有保存')
    } finally {
      setPending(false)
    }
  }

  async function copy(kind: 'full' | 'short') {
    const quotes = currentQuotes()
    const copies = reviewCopies(commentary, quotes, body)
    const text = kind === 'full' ? copies.full : copies.short
    if (!text) {
      setStatus('还没有可复制的文字')
      return
    }
    const ok = await copyPlainText(text)
    setStatus(ok ? (kind === 'full' ? '已复制全文' : '已复制短摘') : '未能复制')
  }

  async function removeDraft(id: string) {
    setError('')
    try {
      await deleteReviewDraft(id)
      setBoard((current) => current ? { ...current, drafts: current.drafts.filter((item) => item.id !== id) } : current)
      if (draftId === id) setDraftId(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '草稿没有删除')
    }
  }

  if (!board) {
    return (
      <section className="review" aria-label="年度回顾">
        {error ? <p className="error">{error}</p> : <p className="state-message">正在整理这一年…</p>}
      </section>
    )
  }

  return (
    <ReviewScreen
      board={board}
      themeKey={themeKey}
      picks={picks}
      dropped={dropped}
      themeName={themeName}
      commentary={commentary}
      body={body}
      draftId={draftId}
      error={error}
      status={status}
      pending={pending}
      onYear={chooseYear}
      onTheme={chooseTheme}
      onCycle={(bookId) => {
        const book = findBook(board.themes, bookId)
        if (!book) return
        setPicks((current) => ({ ...current, [bookId]: cyclePrimary(book.candidates, current[bookId] ?? []) }))
      }}
      onAdd={(bookId) => {
        const book = findBook(board.themes, bookId)
        if (!book) return
        setPicks((current) => ({ ...current, [bookId]: addExtraSentence(book.candidates, current[bookId] ?? []) }))
      }}
      onDrop={(bookId) => setDropped((current) => current.includes(bookId) ? current : [...current, bookId])}
      onRestore={(bookId) => setDropped((current) => current.filter((item) => item !== bookId))}
      onRemoveExtra={(bookId, bookmarkId) => {
        setPicks((current) => ({
          ...current,
          [bookId]: (current[bookId] ?? []).filter((item) => item !== bookmarkId),
        }))
      }}
      onThemeName={setThemeName}
      onCommentary={setCommentary}
      onBody={setBody}
      onCompose={() => setBody(composeReviewArticle(commentary, currentQuotes()))}
      onSave={() => void save()}
      onCopy={(kind) => void copy(kind)}
      onOpenDraft={(id) => void openDraft(id)}
      onDeleteDraft={(id) => void removeDraft(id)}
    />
  )
}

export function ReviewScreen({
  board,
  themeKey,
  picks,
  dropped,
  themeName,
  commentary,
  body,
  draftId,
  error,
  status,
  pending,
  onYear,
  onTheme,
  onCycle,
  onAdd,
  onDrop,
  onRestore,
  onRemoveExtra,
  onThemeName,
  onCommentary,
  onBody,
  onCompose,
  onSave,
  onCopy,
  onOpenDraft,
  onDeleteDraft,
}: ReviewScreenProps) {
  const theme = board.themes.find((item) => item.key === themeKey) ?? null
  const hidden = new Set(dropped)
  const visible = theme?.books.filter((book) => !hidden.has(book.bookId)) ?? []
  const quoteCount = theme ? quotesFromPicks(board.themes, theme.key, picks, dropped).length : 0
  const keptBooks = board.themes.reduce((sum, item) => sum + item.books.length, 0)
  const droppedBooks = dropped.flatMap((bookId) => {
    const book = findBook(board.themes, bookId)
    return book ? [book] : []
  })

  return (
    <section className="review" aria-label="年度回顾">
      <header className="review-lead">
        <h1>回顾</h1>
        <p className="review-kicker">这一年，每本书留一句。</p>
        <p className="review-rule">{board.rule}</p>
      </header>
      <div className="review-years" role="group" aria-label="年份">
        {board.years.map((item) => (
          <button key={item} type="button" aria-pressed={item === board.year} onClick={() => onYear(item)}>
            {item}
          </button>
        ))}
      </div>
      <p className="review-summary">
        {board.year} 年留了 {keptBooks} 本
        {board.withoutSentence > 0 ? `，另有 ${board.withoutSentence} 本没有能单独成句的划线` : ''}
      </p>
      {board.themes.length > 0 ? (
        <div className="review-themes" role="group" aria-label="主题">
          {board.themes.map((item) => (
            <button key={item.key} type="button" aria-pressed={item.key === theme?.key} onClick={() => onTheme(item.key)}>
              {item.label} {item.books.length}
            </button>
          ))}
        </div>
      ) : (
        <p className="state-message">这一年还没有能单独成句的划线。</p>
      )}
      {theme && visible.length === 0 ? <p className="state-message">这个主题里的句子都放下了。</p> : null}
      <ol className="review-lines">
        {visible.map((book) => {
          const ids = picks[book.bookId] ?? []
          const chosen = ids.flatMap((bookmarkId) => {
            const candidate = book.candidates.find((item) => item.bookmarkId === bookmarkId)
            return candidate ? [candidate] : []
          })
          const primary = chosen[0]
          if (!primary) return null
          const extras = chosen.slice(1)
          return (
            <li key={book.bookId} className="review-line">
              <blockquote className="review-quote">{primary.markText}</blockquote>
              <p className="review-book">
                <a href={encounterHref(book.bookId, primary.bookmarkId)}>{quotedBookTitle(book.title)}</a>
                {book.author ? ` · ${book.author}` : ''}
              </p>
              {extras.map((extra) => (
                <div key={extra.bookmarkId} className="review-extra">
                  <blockquote className="review-quote">{extra.markText}</blockquote>
                  <button type="button" onClick={() => onRemoveExtra(book.bookId, extra.bookmarkId)}>去掉这句</button>
                </div>
              ))}
              <div className="review-actions">
                <button type="button" onClick={() => onCycle(book.bookId)} disabled={book.candidates.length < 2}>换一句</button>
                <button type="button" onClick={() => onAdd(book.bookId)} disabled={chosen.length >= book.candidates.length}>再加一句</button>
                <button type="button" onClick={() => onDrop(book.bookId)}>放下</button>
              </div>
            </li>
          )
        })}
      </ol>
      {droppedBooks.length > 0 ? (
        <p className="review-dropped">
          已放下
          {droppedBooks.map((book) => (
            <button key={book.bookId} type="button" onClick={() => onRestore(book.bookId)}>
              收回{quotedBookTitle(book.title)}
            </button>
          ))}
        </p>
      ) : null}
      <div className="review-write">
        <label htmlFor="review-theme">主题</label>
        <input id="review-theme" className="review-theme-input" value={themeName} onChange={(event) => onThemeName(event.target.value)} />
        <label htmlFor="review-commentary">评语</label>
        <textarea
          id="review-commentary"
          className="review-commentary"
          value={commentary}
          placeholder="写你自己的话。引文会附在后面。"
          onChange={(event) => onCommentary(event.target.value)}
        />
        <div className="review-bar">
          <button type="button" onClick={onCompose} disabled={quoteCount === 0}>写成草稿</button>
        </div>
        <label htmlFor="review-body">草稿</label>
        <textarea
          id="review-body"
          className="review-draft"
          value={body}
          placeholder="评语在前，每句引文后空一行，写上 ——《书名》。"
          onChange={(event) => onBody(event.target.value)}
        />
        <div className="review-bar">
          <button type="button" className="review-commit" onClick={onSave} disabled={pending || quoteCount === 0}>
            {draftId ? '保存修改' : '保存'}
          </button>
          <button type="button" onClick={() => onCopy('full')} disabled={quoteCount === 0 && !body.trim()}>复制全文</button>
          <button type="button" onClick={() => onCopy('short')} disabled={quoteCount === 0 && !commentary.trim()}>复制短摘</button>
        </div>
        <p className="review-note">短摘取评语的前 80 字和第一条引文，适合朋友圈或 X。复制之后自己贴出去，这里不会自动发布。</p>
        {status ? <p className="review-status" role="status">{status}</p> : null}
        {error ? <p className="error">{error}</p> : null}
      </div>
      {board.drafts.length > 0 ? (
        <div className="review-history">
          <p>已保存</p>
          {board.drafts.map((draft) => (
            <div key={draft.id}>
              <button type="button" aria-current={draft.id === draftId ? 'true' : undefined} onClick={() => onOpenDraft(draft.id)}>
                {draft.year} · {draft.theme || '未命名'}
              </button>
              <button type="button" onClick={() => onDeleteDraft(draft.id)}>删除</button>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  )
}

function mergePicks(current: Record<string, string[]>, themes: ReviewThemeGroup[]): Record<string, string[]> {
  const next = defaultPicks(themes)
  for (const [bookId, ids] of Object.entries(current)) {
    const book = findBook(themes, bookId)
    if (!book) continue
    const valid = ids.filter((bookmarkId) => book.candidates.some((item) => item.bookmarkId === bookmarkId))
    if (valid.length > 0) next[bookId] = valid
  }
  return next
}

function findBook(themes: ReviewThemeGroup[], bookId: string) {
  for (const theme of themes) {
    const book = theme.books.find((item) => item.bookId === bookId)
    if (book) return book
  }
  return null
}

function rememberDraft(drafts: ReviewBoard['drafts'], draft: { id: string; year: number; theme: string; updatedAt: string }) {
  return [{ id: draft.id, year: draft.year, theme: draft.theme, updatedAt: draft.updatedAt }, ...drafts.filter((item) => item.id !== draft.id)]
}

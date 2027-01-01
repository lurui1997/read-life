import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { getEncounter, getEncounterLines, getPublicEncounter, getPublicEncounterLines } from './api'
import { CopyHighlightButton } from './CopyHighlightButton'
import { encounterHref, encounterView, lengthFilter, readingScope, rememberEncounters, sharedBookHref, type Encounter, type EncounterSection, type EncounterView, type LengthFilter, type ReadingScope } from '../shared/encounter'

const countKey = 'read-life.encounter-count'
const scopeKey = 'read-life.encounter-scope'
const viewKey = 'read-life.encounter-view'
const lengthKey = 'read-life.encounter-length'
const scopes: Array<{ id: ReadingScope; label: string }> = [
  { id: 'all', label: '所有书籍' },
  { id: 'finished', label: '已读完' },
  { id: 'reading', label: '进行中' },
]
const views: Array<{ id: EncounterView; label: string }> = [
  { id: 'flat', label: '随机' },
  { id: 'group', label: '分组' },
  { id: 'category', label: '分类' },
]
const lengths: Array<{ id: LengthFilter; label: string; title: string }> = [
  { id: 'all', label: '全部', title: '长短不论' },
  { id: 'exclude-long', label: '短些', title: '去掉 200 字以上' },
  { id: 'only-long', label: '长些', title: '只看 200 字以上' },
]
const countPresets = [3, 5, 10, 20]
const minCount = 1
const maxCount = 50

export type SectionPage = {
  encounters: Encounter[]
  total: number
  loading: boolean
  error: string
  sub?: string
}

export function EncounterPage({
  libraryVersion,
  shareToken,
}: {
  libraryVersion: number
  shareToken?: string
}) {
  const [encounters, setEncounters] = useState<Encounter[] | null>(null)
  const [sections, setSections] = useState<EncounterSection[] | null>(null)
  const [pages, setPages] = useState<Record<string, SectionPage>>({})
  const [open, setOpen] = useState<string[]>([])
  const [subs, setSubs] = useState<Record<string, string>>({})
  const [sampleKey, setSampleKey] = useState<string | null>(null)
  const [sampleLines, setSampleLines] = useState<Encounter[] | null>(null)
  const [sampleError, setSampleError] = useState('')
  const [count, setCount] = useState(readCount)
  const [scope, setScope] = useState(readScope)
  const [view, setView] = useState(readView)
  const [length, setLength] = useState(readLength)
  const [custom, setCustom] = useState(() => !countPresets.includes(readCount()))
  const [draft, setDraft] = useState(() => String(readCount()))
  const [error, setError] = useState('')
  const epoch = useRef(0)
  const flatHistory = useRef<string[]>([])
  const sampleHistory = useRef<string[]>([])
  const inflight = useRef(new Set<string>())
  const pagesRef = useRef(pages)
  const subsRef = useRef(subs)
  const subGen = useRef<Record<string, number>>({})
  const sampleEpoch = useRef(0)
  const customInput = useRef<HTMLInputElement>(null)
  const focusCustom = useRef(false)
  pagesRef.current = pages
  subsRef.current = subs

  const loadFlat = useCallback((exclude: string[], nextCount: number, nextScope: ReadingScope, nextLength: LengthFilter, scroll: boolean, mine: number) => {
    if (exclude.length === 0) flatHistory.current = []
    setError('')
    const request = shareToken
      ? getPublicEncounter(shareToken, exclude, nextCount, nextScope, 'flat', '', '', nextLength)
      : getEncounter(exclude, nextCount, nextScope, 'flat', '', '', nextLength)
    void request
      .then((next) => {
        if (mine !== epoch.current || !('encounters' in next)) return
        flatHistory.current = rememberEncounters(exclude, next.encounters.map((item) => item.bookmarkId))
        flushSync(() => {
          setSections(null)
          setEncounters(next.encounters)
        })
        if (scroll) window.scrollTo({ top: 0, behavior: 'auto' })
      })
      .catch((reason: Error) => {
        if (mine === epoch.current) setError(reason.message)
      })
  }, [shareToken])

  const loadSample = useCallback((key: string, exclude: string[], sub: string) => {
    if (exclude.length === 0) sampleHistory.current = []
    const mine = ++sampleEpoch.current
    setSampleError('')
    setSampleLines(null)
    const request = shareToken
      ? getPublicEncounter(shareToken, exclude, count, scope, 'flat', key, sub, length)
      : getEncounter(exclude, count, scope, 'flat', key, sub, length)
    void request
      .then((next) => {
        if (mine !== sampleEpoch.current || !('encounters' in next)) return
        sampleHistory.current = rememberEncounters(exclude, next.encounters.map((item) => item.bookmarkId))
        setSampleLines(next.encounters)
      })
      .catch((reason: Error) => {
        if (mine !== sampleEpoch.current) return
        setSampleError(reason.message)
      })
  }, [count, length, scope, shareToken])

  const fetchLines = useCallback((key: string, offset: number, mine: number, sub?: string) => {
    if (view === 'flat') return
    const chosen = (sub ?? subsRef.current[key] ?? '全部').trim() || '全部'
    const generation = subGen.current[key] ?? 0
    const token = `${mine}:${view}:${key}:${chosen}:${offset}`
    if (inflight.current.has(token)) return
    inflight.current.add(token)
    setPages((current) => {
      const prev = current[key]
      return {
        ...current,
        [key]: {
          encounters: offset === 0 ? [] : (prev?.encounters ?? []),
          total: prev?.total ?? 0,
          loading: true,
          error: '',
          sub: chosen,
        },
      }
    })
    const request = shareToken
      ? getPublicEncounterLines(shareToken, key, scope, view, offset, undefined, chosen)
      : getEncounterLines(key, scope, view, offset, undefined, chosen)
    void request
      .then((page) => {
        if (mine !== epoch.current || (subGen.current[key] ?? 0) !== generation) return
        setPages((current) => {
          const prev = current[key]
          const encounters = offset === 0 ? page.encounters : [...(prev?.encounters ?? []), ...page.encounters]
          return { ...current, [key]: { encounters, total: page.total, loading: false, error: '', sub: chosen } }
        })
      })
      .catch((reason: Error) => {
        if (mine !== epoch.current || (subGen.current[key] ?? 0) !== generation) return
        setPages((current) => {
          const prev = current[key]
          return {
            ...current,
            [key]: {
              encounters: prev?.encounters ?? [],
              total: prev?.total ?? 0,
              loading: false,
              error: reason.message,
              sub: chosen,
            },
          }
        })
      })
      .finally(() => {
        inflight.current.delete(token)
      })
  }, [scope, shareToken, view])

  useEffect(() => {
    if (view !== 'flat') return
    setEncounters(null)
    setSections(null)
    setPages({})
    loadFlat([], count, scope, length, false, ++epoch.current)
  }, [libraryVersion, count, length, scope, view, loadFlat])

  useEffect(() => {
    if (view === 'flat') return
    subsRef.current = {}
    subGen.current = {}
    setSubs({})
    setEncounters(null)
    setSections(null)
    setPages({})
    const mine = ++epoch.current
    setError('')
    const request = shareToken
      ? getPublicEncounter(shareToken, [], 3, scope, view)
      : getEncounter([], 3, scope, view)
    void request
      .then((next) => {
        if (mine !== epoch.current || !('sections' in next)) return
        setSections(next.sections)
        setOpen((current) => current.filter((key) => next.sections.some((section) => section.key === key)))
      })
      .catch((reason: Error) => {
        if (mine === epoch.current) setError(reason.message)
      })
  }, [libraryVersion, scope, shareToken, view])

  useEffect(() => {
    if (view === 'flat' || !sections) return
    const mine = epoch.current
    for (const key of open) {
      if (!sections.some((section) => section.key === key)) continue
      const wanted = subsRef.current[key] ?? '全部'
      const existing = pagesRef.current[key]
      if (existing?.sub === wanted && (existing.loading || existing.error || existing.encounters.length > 0 || existing.total > 0)) continue
      fetchLines(key, 0, mine, wanted)
    }
  }, [fetchLines, open, sections, subs, view])

  const sampleSub = sampleKey ? (subs[sampleKey] ?? '全部') : '全部'
  useEffect(() => {
    if (view !== 'category' || !sampleKey) return
    loadSample(sampleKey, [], sampleSub)
  }, [libraryVersion, loadSample, sampleKey, sampleSub, view])

  useEffect(() => {
    if (view === 'category') return
    sampleEpoch.current += 1
    setSampleKey(null)
    setSampleLines(null)
    setSampleError('')
  }, [view])

  useEffect(() => {
    setDraft(String(count))
  }, [count])

  useEffect(() => {
    if (!custom || !focusCustom.current) return
    focusCustom.current = false
    customInput.current?.focus()
    customInput.current?.select()
  }, [custom])

  const refresh = useCallback(() => {
    if (view === 'category' && sampleKey) {
      const seen = sampleHistory.current
      const exclude = seen.length > 0 ? seen : (sampleLines ?? []).map((item) => item.bookmarkId)
      loadSample(sampleKey, exclude, subsRef.current[sampleKey] ?? '全部')
      return
    }
    if (view !== 'flat') return
    const seen = flatHistory.current
    const exclude = seen.length > 0 ? seen : (encounters ?? []).map((item) => item.bookmarkId)
    loadFlat(exclude, count, scope, length, true, ++epoch.current)
  }, [count, encounters, length, loadFlat, loadSample, sampleKey, sampleLines, scope, view])

  useEffect(() => {
    if (view !== 'flat' && !(view === 'category' && sampleKey)) return
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'r' && event.key !== 'R') return
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target
      if (target instanceof HTMLElement && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      event.preventDefault()
      refresh()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [refresh, sampleKey, view])

  function changeCount(next: number) {
    const clamped = Math.min(maxCount, Math.max(minCount, next))
    setCount(clamped)
    try {
      localStorage.setItem(countKey, String(clamped))
    } catch {
      // 浏览器拒绝存储时，这次页面里的条数仍然有效
    }
  }

  function chooseCount(value: string) {
    if (value === 'custom') {
      focusCustom.current = true
      setCustom(true)
      return
    }
    setCustom(false)
    changeCount(Number(value))
  }

  function commitDraft() {
    const next = Number(draft)
    if (!Number.isInteger(next)) {
      setDraft(String(count))
      return
    }
    changeCount(next)
  }

  function chooseScope(next: ReadingScope) {
    setScope(next)
    try {
      localStorage.setItem(scopeKey, next)
    } catch {
      // 写不进时，这次页面里的范围仍然有效
    }
  }

  function chooseView(next: EncounterView) {
    setView(next)
    try {
      localStorage.setItem(viewKey, next)
    } catch {
      // 写不进时，这次页面里的看法仍然有效
    }
  }

  function chooseLength(next: LengthFilter) {
    setLength(next)
    try {
      localStorage.setItem(lengthKey, next)
    } catch {
      // 写不进时，这次页面里的长度选择仍然有效
    }
  }

  function toggleSection(key: string) {
    const opening = !open.includes(key)
    setOpen((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key])
    if (!opening && key === sampleKey) {
      sampleEpoch.current += 1
      setSampleKey(null)
      setSampleLines(null)
      setSampleError('')
    }
    const page = pagesRef.current[key]
    if (opening && page?.error && page.encounters.length === 0) {
      setPages((current) => {
        const next = { ...current }
        delete next[key]
        return next
      })
    }
  }

  function chooseSub(key: string, sub: string) {
    const chosen = sub.trim() || '全部'
    if ((subsRef.current[key] ?? '全部') === chosen) return
    subsRef.current = { ...subsRef.current, [key]: chosen }
    subGen.current[key] = (subGen.current[key] ?? 0) + 1
    setSubs((current) => ({ ...current, [key]: chosen }))
    setPages((current) => {
      if (!(key in current)) return current
      const next = { ...current }
      delete next[key]
      return next
    })
  }

  function toggleSample(key: string) {
    setSampleError('')
    if (sampleKey === key) {
      sampleEpoch.current += 1
      setSampleKey(null)
      setSampleLines(null)
      return
    }
    setSampleLines(null)
    setSampleKey(key)
  }

  function loadMore(key: string) {
    const page = pages[key]
    if (!page || page.loading || page.encounters.length >= page.total) return
    fetchLines(key, page.encounters.length, epoch.current, page.sub)
  }

  const waiting = encounters == null && sections == null && !error
  const flatEmpty = view === 'flat' && encounters?.length === 0
  const groupedEmpty = view !== 'flat' && sections?.length === 0

  return (
    <section className="encounter-page" aria-label="划线">
      <div className="encounter-scopes" role="group" aria-label="划线范围">
        {scopes.map((item) => (
          <button key={item.id} type="button" aria-pressed={scope === item.id} onClick={() => chooseScope(item.id)}>
            {item.label}
          </button>
        ))}
      </div>
      <div className="encounter-scopes encounter-facets" role="group" aria-label="聚合方式">
        {views.map((item) => (
          <button key={item.id} type="button" aria-pressed={view === item.id} onClick={() => chooseView(item.id)}>
            {item.label}
          </button>
        ))}
      </div>
      {error ? <p className="error">{error}</p> : null}
      {waiting ? <p className="state-message">{view === 'flat' ? '正在抽出…' : '正在列出…'}</p> : null}
      {flatEmpty || groupedEmpty ? <p className="state-message">{encounterEmptyCopy(scope, view, view === 'flat' ? length : 'all')}</p> : null}
      {view === 'flat' && encounters && encounters.length > 0 ? <EncounterList lines={encounters} shareToken={shareToken} /> : null}
      {view !== 'flat' && sections && sections.length > 0 ? (
        <EncounterSections
          sections={sections}
          open={open}
          pages={pages}
          shareToken={shareToken}
          subs={subs}
          onToggle={toggleSection}
          onMore={loadMore}
          onSub={chooseSub}
          onSample={view === 'category' ? toggleSample : undefined}
          sample={sampleKey ? { key: sampleKey, lines: sampleLines, error: sampleError, sub: subs[sampleKey] ?? '全部', length } : null}
          sampleTools={sampleKey ? drawTools(refresh) : undefined}
        />
      ) : null}
      {view === 'flat' ? drawTools(refresh) : null}
    </section>
  )

  function drawTools(onRefresh: () => void) {
    return (
      <div className="encounter-tools">
        <button type="button" className="encounter-refresh" aria-keyshortcuts="r" onClick={onRefresh}>
          重新随机
        </button>
        <div className="encounter-tools-end">
          <div className="encounter-lengths" role="group" aria-label="划线长短">
            {lengths.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={length === item.id}
                title={item.title}
                onClick={() => chooseLength(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <label className="encounter-count">
            <select aria-label="每次条数" value={custom ? 'custom' : String(count)} onChange={(event) => chooseCount(event.target.value)}>
              {countPresets.map((preset) => (
                <option key={preset} value={preset}>{preset} 条</option>
              ))}
              <option value="custom">自定义</option>
            </select>
            {custom ? (
              <input
                ref={customInput}
                type="number"
                inputMode="numeric"
                min={minCount}
                max={maxCount}
                aria-label="自定义条数"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onBlur={commitDraft}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return
                  event.preventDefault()
                  commitDraft()
                }}
              />
            ) : null}
          </label>
        </div>
      </div>
    )
  }
}

export type SectionSample = {
  key: string
  lines: Encounter[] | null
  error: string
  sub: string
  length?: LengthFilter
}

export function EncounterSections({
  sections,
  open,
  pages,
  shareToken,
  subs,
  onToggle,
  onMore,
  onSub,
  onSample,
  sample,
  sampleTools,
}: {
  sections: EncounterSection[]
  open: string[]
  pages: Record<string, SectionPage>
  shareToken?: string
  subs?: Record<string, string>
  onToggle: (key: string) => void
  onMore: (key: string) => void
  onSub?: (key: string, sub: string) => void
  onSample?: (key: string) => void
  sample?: SectionSample | null
  sampleTools?: ReactNode
}) {
  return (
    <div className="encounter-sections">
      {sections.map((section) => {
        const expanded = open.includes(section.key)
        const tails = section.subs ?? []
        const selected = subs?.[section.key] ?? '全部'
        const activeSub = expanded && selected !== '全部' ? tails.find((item) => item.label === selected) ?? null : null
        const bookCount = activeSub?.bookCount ?? section.bookCount
        const lineCount = activeSub?.lineCount ?? section.lineCount
        const sampling = sample?.key === section.key
        return (
          <section key={section.key} className="encounter-section">
            <button type="button" className={expanded ? 'encounter-section-head open' : 'encounter-section-head'} aria-expanded={expanded} onClick={() => onToggle(section.key)}>
              <span>{section.label}</span>
              <span className="section-count">{bookCount} 本 · {lineCount} 条</span>
            </button>
            {expanded && (tails.length > 0 || onSample) ? (
              <div className="encounter-section-bar encounter-subfilters">
                {tails.length > 0 ? (
                  <div className="browse-filters" role="group" aria-label={`${section.label}的二级分类`}>
                    {['全部', ...tails.map((item) => item.label)].map((label) => {
                      const pressed = selected === label
                      return (
                        <button
                          key={label}
                          type="button"
                          className={pressed ? 'filter-chip active' : 'filter-chip'}
                          aria-pressed={pressed}
                          onClick={() => onSub?.(section.key, label)}
                        >
                          {label}
                        </button>
                      )
                    })}
                  </div>
                ) : null}
                {onSample ? (
                  <button type="button" className="encounter-refresh" aria-pressed={sampling} onClick={() => onSample(section.key)}>
                    {sampling ? '看全部' : '随机看看'}
                  </button>
                ) : null}
              </div>
            ) : null}
            {expanded && sampling ? (
              <SampleBody label={section.label} sample={sample} shareToken={shareToken} tools={sampleTools} />
            ) : null}
            {expanded && !sampling ? <SectionBody page={pages[section.key]} shareToken={shareToken} onMore={() => onMore(section.key)} /> : null}
          </section>
        )
      })}
    </div>
  )
}

function SampleBody({
  label,
  sample,
  shareToken,
  tools,
}: {
  label: string
  sample: SectionSample
  shareToken?: string
  tools?: ReactNode
}) {
  if (sample.lines == null && !sample.error) return <p className="state-message">正在抽出…</p>
  if (sample.error && sample.lines == null) return <p className="error">{sample.error}</p>
  const lines = sample.lines ?? []
  return (
    <>
      {lines.length === 0 ? <p className="state-message">{categorySampleEmpty(label, sample.sub, sample.length)}</p> : <EncounterList lines={lines} shareToken={shareToken} />}
      {tools}
    </>
  )
}

function categorySampleEmpty(label: string, sub: string, length: LengthFilter = 'all'): string {
  const name = sub && sub !== '全部' ? sub : label
  if (length === 'exclude-long') return `${name}里，没有短于 200 字的划线。`
  if (length === 'only-long') return `${name}里，没有 200 字以上的划线。`
  return `${name}里，还没有划线。`
}

function SectionBody({
  page,
  shareToken,
  onMore,
}: {
  page: SectionPage | undefined
  shareToken?: string
  onMore: () => void
}) {
  if (!page || (page.loading && page.encounters.length === 0)) return <p className="state-message">正在列出…</p>
  if (page.error && page.encounters.length === 0) return <p className="error">{page.error}</p>
  if (page.encounters.length === 0) return <p className="state-message">这里还没有划线。</p>
  const rest = page.total - page.encounters.length
  return (
    <>
      <EncounterList lines={page.encounters} shareToken={shareToken} />
      {page.error ? <p className="error">{page.error}</p> : null}
      {rest > 0 ? (
        <button type="button" className="encounter-more" onClick={onMore} disabled={page.loading}>
          {page.loading ? '正在列出…' : `还有 ${rest} 条`}
        </button>
      ) : null}
    </>
  )
}

export function EncounterList({ lines, shareToken }: { lines: Encounter[]; shareToken?: string }) {
  return (
    <ol className="encounter-list">
      {lines.map((encounter) => {
        const href = shareToken ? sharedBookHref(shareToken, encounter.bookId, encounter.bookmarkId) : encounterHref(encounter.bookId, encounter.bookmarkId)
        const title = encounter.title || '未命名'
        return (
          <li key={encounter.bookmarkId} className="encounter">
            <a className="encounter-link" href={href} target="_blank" rel="noreferrer">
              <p className="encounter-line">{encounter.markText}</p>
              <span className="encounter-title">{title}</span>
              <span className="encounter-go">去这一章</span>
            </a>
            <CopyHighlightButton markText={encounter.markText} title={title} />
          </li>
        )
      })}
    </ol>
  )
}

function readView(): EncounterView {
  try {
    return encounterView(localStorage.getItem(viewKey))
  } catch {
    return 'flat'
  }
}

function readScope(): ReadingScope {
  try {
    return readingScope(localStorage.getItem(scopeKey))
  } catch {
    return 'all'
  }
}

function readLength(): LengthFilter {
  try {
    return lengthFilter(localStorage.getItem(lengthKey))
  } catch {
    return 'all'
  }
}

export function encounterEmptyCopy(scope: ReadingScope, _view: EncounterView, length: LengthFilter = 'all'): string {
  const where = scope === 'finished' ? '已读完的书里，' : scope === 'reading' ? '进行中的书里，' : ''
  if (length === 'exclude-long') return `${where}没有短于 200 字的划线。`
  if (length === 'only-long') return `${where}没有 200 字以上的划线。`
  return `${where}还没有划线。`
}

function readCount(): number {
  try {
    const count = Number(localStorage.getItem(countKey))
    if (Number.isInteger(count) && count >= minCount && count <= maxCount) return count
  } catch {
    // 读不到时用默认三条
  }
  return 3
}

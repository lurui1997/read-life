export type EncounterCandidate = {
  bookmarkId: string
  bookId: string
  title: string
  chapterUid: number
  markText: string
  readUpdateTime: number | null
}

export type Encounter = {
  bookmarkId: string
  bookId: string
  title: string
  chapterUid: number
  markText: string
}

export type ReadingScope = 'all' | 'finished' | 'reading'

export type LengthFilter = 'all' | 'exclude-long' | 'only-long'

export const longHighlightLength = 200

export type HighlightLine = EncounterCandidate & {
  finishReading: boolean
  progress: number | null
  category: string | null
}

export type EncounterView = 'flat' | 'group' | 'category'

export type EncounterSubcategory = {
  label: string
  bookCount: number
  lineCount: number
}

export type EncounterSection = {
  key: string
  label: string
  bookCount: number
  lineCount: number
  subs: EncounterSubcategory[]
}

export type EncounterSource = {
  bookmarkId: string
  bookId: string
  title: string
  chapterUid: number
  chapterIdx: number
  range: string | null
  finishReading: boolean
  progress: number | null
  category: string | null
}

export type SectionLine = EncounterSource & { groupNames: string[] }

export const sectionPageSize = 40
export const sectionPageMax = 100
export const encounterHistoryLimit = 4000

export function rememberEncounters(history: readonly string[], batch: readonly string[], limit = encounterHistoryLimit): string[] {
  const merged = [...history, ...batch]
  if (merged.length <= limit) return merged
  return merged.slice(merged.length - limit)
}

export function encounterView(raw: string | null | undefined): EncounterView {
  if (raw === 'group' || raw === 'category') return raw
  return 'flat'
}

export function readingScope(raw: string | null | undefined): ReadingScope {
  if (raw === 'finished' || raw === 'reading') return raw
  return 'all'
}

export function lengthFilter(raw: string | null | undefined): LengthFilter {
  if (raw === 'exclude-long' || raw === 'only-long') return raw
  return 'all'
}

export function highlightLength(text: string): number {
  return [...text.trim()].length
}

export function inLengthFilter(text: string, filter: LengthFilter): boolean {
  if (filter === 'all') return true
  const long = highlightLength(text) >= longHighlightLength
  return filter === 'only-long' ? long : !long
}

export function filterByLength<T extends { markText: string }>(lines: T[], filter: LengthFilter): T[] {
  if (filter === 'all') return lines
  return lines.filter((line) => inLengthFilter(line.markText, filter))
}

export function inReadingScope(book: { finishReading: boolean; progress: number | null }, scope: ReadingScope): boolean {
  if (scope === 'all') return true
  const finished = book.finishReading || (book.progress ?? 0) >= 100
  if (scope === 'finished') return finished
  return !finished && (book.progress ?? 0) > 0
}

const FORGOTTEN_SECONDS = 90 * 24 * 60 * 60
const CONNECTIVE = /^(但是|所以|因此|因而|于是|然而|不过|而且|并且|同时|此外|另外|接着|然后|从而|上述|对此|也就是说|换句话说|如上所述|与此同时|尽管如此|由此可见|正因为如此|其中|后者|前者)/
const ENGLISH_OPENER = /^(and|but|so|because|however|therefore|then|this|that|it|he|she|they)\b/i

export function isStandaloneSentence(text: string): boolean {
  const trimmed = text.trim()
  if (trimmed.length === 0 || /[\r\n]/.test(trimmed)) return false
  if (trimmed.includes('…') || trimmed.includes('...')) return false
  if (!quotesBalanced(trimmed)) return false
  const cjk = trimmed.match(/[\u3400-\u9fff]/g)?.length ?? 0
  if (cjk >= 8) return isStandaloneChinese(trimmed)
  if (cjk === 0) return isStandaloneEnglish(trimmed)
  return false
}

export function isForgotten(readUpdateTime: number | null, now: Date): boolean {
  if (readUpdateTime == null || readUpdateTime <= 0) return true
  return readUpdateTime <= Math.floor(now.getTime() / 1000) - FORGOTTEN_SECONDS
}

export function pickEncounters(
  candidates: EncounterCandidate[],
  now: Date,
  count = 3,
  random: () => number = Math.random,
  exclude: ReadonlySet<string> | readonly string[] = new Set(),
): Encounter[] {
  void now
  const eligible = candidates.filter((item) => item.markText.trim().length > 0)
  if (Array.isArray(exclude)) {
    return varyDisplayedOrder(pickInBookOrder(eligible, count, random, exclude), random, exclude, eligible.length)
  }
  const blocked = new Set(exclude)
  return varyDisplayedOrder(pickFromBlockedSet(eligible, count, random, blocked), random, [...blocked], eligible.length)
}

function pickFromBlockedSet(
  eligible: EncounterCandidate[],
  count: number,
  random: () => number,
  exclude: ReadonlySet<string>,
): Encounter[] {
  const blocked = new Set(exclude)
  const fresh = eligible.filter((item) => !blocked.has(item.bookmarkId))
  const used = eligible.filter((item) => blocked.has(item.bookmarkId))
  const seenBooks = new Set<string>()
  const previousBooks = new Set(used.map((item) => item.bookId))
  const chosen: Encounter[] = []

  const unseen = takeBooks(fresh.filter((item) => !previousBooks.has(item.bookId)), count, random, seenBooks)
  chosen.push(...unseen.chosen)
  const seenBefore = takeBooks(fresh.filter((item) => previousBooks.has(item.bookId)), count - chosen.length, random, seenBooks)
  chosen.push(...seenBefore.chosen)
  chosen.push(...drawFrom([...unseen.rest, ...seenBefore.rest], count - chosen.length, random))
  if (chosen.length >= count) return chosen

  const reused = takeBooks(used, count - chosen.length, random, seenBooks)
  chosen.push(...reused.chosen)
  if (chosen.length >= count) return chosen
  return [...chosen, ...drawFrom(reused.rest, count - chosen.length, random)]
}

function varyDisplayedOrder(
  chosen: Encounter[],
  random: () => number,
  history: readonly string[],
  eligibleCount: number,
): Encounter[] {
  if (chosen.length < 2) return chosen
  const ordered = shuffle(chosen, random)
  if (eligibleCount < 2) return ordered
  const previous = history.slice(-ordered.length)
  if (!sameBookmarkOrder(ordered, previous)) return ordered
  const rotated = [...ordered.slice(1), ordered[0]!]
  if (!sameBookmarkOrder(rotated, previous)) return rotated
  return [...ordered].reverse()
}

function sameBookmarkOrder(items: readonly Encounter[], ids: readonly string[]): boolean {
  return items.length === ids.length && items.every((item, index) => item.bookmarkId === ids[index])
}

function pickInBookOrder(
  eligible: EncounterCandidate[],
  count: number,
  random: () => number,
  exclude: readonly string[],
): Encounter[] {
  const blocked = new Set(exclude)
  const byBook = new Map<string, EncounterCandidate[]>()
  for (const item of eligible) {
    const lines = byBook.get(item.bookId) ?? []
    lines.push(item)
    byBook.set(item.bookId, lines)
  }
  const shown = shownBookOrder(exclude, eligible)
  const shownBooks = new Set(shown)
  const unseen = shuffle([...byBook.keys()].filter((bookId) => !shownBooks.has(bookId)), random)
  const queue = [...unseen, ...shown.filter((bookId) => byBook.has(bookId))]
  const chosen: Encounter[] = []
  const rest: EncounterCandidate[] = []
  for (const bookId of queue) {
    const lines = byBook.get(bookId) ?? []
    if (chosen.length >= count) {
      rest.push(...lines)
      continue
    }
    const picked = pickLine(lines, blocked, random)
    if (!picked) continue
    chosen.push(toEncounter(picked.item))
    rest.push(...picked.rest)
  }
  if (chosen.length >= count) return chosen
  const freshRest = rest.filter((item) => !blocked.has(item.bookmarkId))
  const usedRest = rest.filter((item) => blocked.has(item.bookmarkId))
  const extraFresh = drawFrom(freshRest, count - chosen.length, random)
  const extraUsed = drawFrom(usedRest, count - chosen.length - extraFresh.length, random)
  return [...chosen, ...extraFresh, ...extraUsed]
}

function pickLine(
  lines: EncounterCandidate[],
  blocked: ReadonlySet<string>,
  random: () => number,
): { item: EncounterCandidate; rest: EncounterCandidate[] } | null {
  const fresh = lines.filter((item) => !blocked.has(item.bookmarkId))
  const pool = fresh.length > 0 ? fresh : lines
  const index = Math.min(pool.length - 1, Math.floor(random() * pool.length))
  const item = pool[index]
  if (!item) return null
  return { item, rest: lines.filter((line) => line !== item) }
}

function shownBookOrder(ids: readonly string[], eligible: EncounterCandidate[]): string[] {
  const bookOf = new Map(eligible.map((item) => [item.bookmarkId, item.bookId]))
  const last = new Map<string, number>()
  ids.forEach((id, index) => {
    const bookId = bookOf.get(id)
    if (!bookId) return
    last.set(bookId, index)
  })
  return [...last.entries()].sort((left, right) => left[1] - right[1]).map(([bookId]) => bookId)
}

function takeBooks(
  pool: EncounterCandidate[],
  count: number,
  random: () => number,
  seenBooks: Set<string>,
): { chosen: Encounter[]; rest: EncounterCandidate[] } {
  if (count <= 0 || pool.length === 0) return { chosen: [], rest: pool }
  const byBook = new Map<string, EncounterCandidate[]>()
  const rest: EncounterCandidate[] = []
  for (const item of pool) {
    if (seenBooks.has(item.bookId)) {
      rest.push(item)
      continue
    }
    const lines = byBook.get(item.bookId) ?? []
    lines.push(item)
    byBook.set(item.bookId, lines)
  }
  const chosen: Encounter[] = []
  for (const bookId of shuffle([...byBook.keys()], random)) {
    const lines = byBook.get(bookId) ?? []
    if (chosen.length >= count) {
      rest.push(...lines)
      continue
    }
    const index = Math.min(lines.length - 1, Math.floor(random() * lines.length))
    const item = lines[index]
    if (!item) continue
    seenBooks.add(bookId)
    chosen.push(toEncounter(item))
    rest.push(...lines.filter((_, lineIndex) => lineIndex !== index))
  }
  return { chosen, rest }
}

function drawFrom(pool: EncounterCandidate[], count: number, random: () => number): Encounter[] {
  const bag = [...pool]
  const chosen: Encounter[] = []
  while (chosen.length < count && bag.length > 0) {
    const index = Math.min(bag.length - 1, Math.floor(random() * bag.length))
    const [item] = bag.splice(index, 1)
    if (!item) break
    chosen.push(toEncounter(item))
  }
  return chosen
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const result = [...items]
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = Math.min(index, Math.floor(random() * (index + 1)))
    const current = result[index]!
    result[index] = result[swap]!
    result[swap] = current
  }
  return result
}

function topCategory(category: string | null | undefined): string {
  const trimmed = category?.trim() ?? ''
  if (!trimmed) return '未分类'
  const head = trimmed.split('-')[0]?.trim()
  return head || '未分类'
}

export function categoryTail(category: string | null | undefined): string {
  const trimmed = category?.trim() ?? ''
  if (!trimmed) return ''
  return trimmed.split('-').slice(1).join('-').trim()
}

function matchesSubcategory(category: string | null | undefined, sub: string | null | undefined): boolean {
  const chosen = sub?.trim() ?? ''
  if (!chosen || chosen === '全部') return true
  return categoryTail(category) === chosen
}

export function categoryPool<T extends { category: string | null }>(
  lines: T[],
  section?: string | null,
  sub?: string | null,
): T[] {
  const key = section?.trim() ?? ''
  if (!key) return lines
  return lines.filter((line) => topCategory(line.category) === key && matchesSubcategory(line.category, sub))
}

export function sectionPageWindow(offset: number, limit: number): { offset: number; limit: number } {
  const safeOffset = Number.isInteger(offset) && offset > 0 ? offset : 0
  const safeLimit = Number.isInteger(limit) ? Math.min(sectionPageMax, Math.max(1, limit)) : sectionPageSize
  return { offset: safeOffset, limit: safeLimit }
}

function sectionKeys(line: { category: string | null; groupNames: string[] }, view: Exclude<EncounterView, 'flat'>): string[] {
  if (view === 'category') return [topCategory(line.category)]
  return line.groupNames.length > 0 ? line.groupNames : ['未分组']
}

export function pageSectionHighlights<T extends SectionLine>(
  lines: T[],
  view: Exclude<EncounterView, 'flat'>,
  section: string,
  offset: number,
  limit: number,
  sub?: string | null,
): { lines: T[]; total: number; offset: number; limit: number } {
  const window = sectionPageWindow(offset, limit)
  const matched = lines
    .filter((line) => sectionKeys(line, view).includes(section) && (view !== 'category' || matchesSubcategory(line.category, sub)))
    .sort(compareSectionLines)
  return {
    lines: matched.slice(window.offset, window.offset + window.limit),
    total: matched.length,
    offset: window.offset,
    limit: window.limit,
  }
}

function compareSectionLines(left: SectionLine, right: SectionLine): number {
  const title = left.title.localeCompare(right.title, 'zh-CN') || left.bookId.localeCompare(right.bookId)
  if (title !== 0) return title
  const chapter = left.chapterIdx - right.chapterIdx || left.chapterUid - right.chapterUid
  if (chapter !== 0) return chapter
  const leftStart = rangeStart(left.range)
  const rightStart = rangeStart(right.range)
  if (leftStart == null && rightStart == null) return left.bookmarkId.localeCompare(right.bookmarkId)
  if (leftStart == null) return 1
  if (rightStart == null) return -1
  if (leftStart !== rightStart) return leftStart - rightStart
  return left.bookmarkId.localeCompare(right.bookmarkId)
}

function rangeStart(range: string | null): number | null {
  if (!range) return null
  const head = range.split('-')[0] ?? ''
  if (!/^-?\d+$/.test(head)) return null
  return Number(head)
}

function toEncounter(item: EncounterCandidate): Encounter {
  return {
    bookmarkId: item.bookmarkId,
    bookId: item.bookId,
    title: item.title,
    chapterUid: item.chapterUid,
    markText: item.markText.trim(),
  }
}

export function aggregateEncounters(
  lines: Array<{ bookId: string; category: string | null; groupNames: string[] }>,
  view: Exclude<EncounterView, 'flat'>,
): EncounterSection[] {
  const buckets = new Map<string, Array<{ bookId: string; category: string | null }>>()
  for (const line of lines) {
    for (const key of sectionKeys(line, view)) {
      const bucket = buckets.get(key) ?? []
      bucket.push(line)
      buckets.set(key, bucket)
    }
  }
  return [...buckets.entries()]
    .map(([key, bucket]) => ({
      key,
      label: key,
      bookCount: new Set(bucket.map((line) => line.bookId)).size,
      lineCount: bucket.length,
      subs: view === 'category' ? subcategoryStats(bucket) : [],
    }))
    .sort((left, right) => right.lineCount - left.lineCount || left.label.localeCompare(right.label, 'zh-CN'))
}

function subcategoryStats(bucket: Array<{ bookId: string; category: string | null }>): EncounterSubcategory[] {
  const groups = new Map<string, Array<{ bookId: string }>>()
  for (const line of bucket) {
    const tail = categoryTail(line.category)
    if (!tail) continue
    const grouped = groups.get(tail) ?? []
    grouped.push(line)
    groups.set(tail, grouped)
  }
  return [...groups.entries()]
    .map(([label, grouped]) => ({
      label,
      bookCount: new Set(grouped.map((line) => line.bookId)).size,
      lineCount: grouped.length,
    }))
    .sort((left, right) => left.label.localeCompare(right.label, 'zh-CN'))
}

export function encounterHref(bookId: string, bookmarkId: string): string {
  return `/book/${encodeURIComponent(bookId)}#h=${encodeURIComponent(bookmarkId)}`
}

export function sharedBookHref(token: string, bookId: string, bookmarkId?: string): string {
  const path = `/s/${encodeURIComponent(token)}/book/${encodeURIComponent(bookId)}`
  return bookmarkId ? `${path}#h=${encodeURIComponent(bookmarkId)}` : path
}

export function bookmarkIdFromHash(hash: string): string | null {
  if (!hash.startsWith('#h=')) return null
  try {
    const bookmarkId = decodeURIComponent(hash.slice(3))
    return bookmarkId.length > 0 ? bookmarkId : null
  } catch {
    return null
  }
}

function quotesBalanced(text: string): boolean {
  const pairs: Array<[string, string]> = [['「', '」'], ['『', '』'], ['“', '”'], ['‘', '’'], ['《', '》']]
  return pairs.every(([open, close]) => depthBalanced(text, open, close)) && (text.match(/"/g) ?? []).length % 2 === 0
}

function depthBalanced(text: string, open: string, close: string): boolean {
  let depth = 0
  for (const char of text) {
    if (char === open) depth += 1
    else if (char === close) {
      depth -= 1
      if (depth < 0) return false
    }
  }
  return depth === 0
}

function isStandaloneChinese(text: string): boolean {
  const length = [...text].length
  if (length < 12 || length > 72) return false
  const core = text.replace(/[」』”"’']+$/u, '')
  if (!/[。！？!?]$/u.test(core)) return false
  if (/[。！？!?]/.test(core.slice(0, -1))) return false
  const spoken = core.replace(/^[「『“"‘']+/u, '')
  return !CONNECTIVE.test(spoken)
}

function isStandaloneEnglish(text: string): boolean {
  if (text.length < 24 || text.length > 180) return false
  if (!/[.!?]$/.test(text)) return false
  if (/[.!?]/.test(text.slice(0, -1))) return false
  return !ENGLISH_OPENER.test(text)
}


import type { BookDetail } from './types'

export function highlightsToMarkdown(book: BookDetail): string {
  const lines = [`# ${oneLine(book.title) || '未命名'}`, '', oneLine(book.author)]
  for (const chapter of book.chapters) {
    if (chapter.highlights.length === 0) continue
    lines.push('', `## ${oneLine(chapter.title) || '未分章'}`, '')
    chapter.highlights.forEach((highlight, index) => {
      if (index > 0) lines.push('')
      for (const row of highlight.markText.split(/\r\n?|\n/)) lines.push(`> ${row}`)
    })
  }
  return `${lines.join('\n')}\n`
}

export function highlightsToCsv(book: BookDetail): string {
  const rows = ['书名,作者,章节,划线']
  const title = oneLine(book.title)
  const author = oneLine(book.author)
  for (const chapter of book.chapters) {
    const chapterTitle = oneLine(chapter.title)
    for (const highlight of chapter.highlights) {
      rows.push([title, author, chapterTitle, highlight.markText].map(csvField).join(','))
    }
  }
  return `\uFEFF${rows.join('\n')}\n`
}

export function exportFilename(title: string, extension: 'md' | 'csv'): string {
  // Control characters are not allowed in filenames on common filesystems.
  const cleaned = (oneLine(title) || '未命名').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim()
  const last = cleaned.charCodeAt(79)
  const truncated = cleaned.slice(0, last >= 0xd800 && last <= 0xdbff ? 79 : 80).trimEnd()
  return `${truncated || '未命名'} 划线.${extension}`
}

export function contentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '') || 'highlights'
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`
}

function oneLine(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim()
}

function csvField(value: string): string {
  // Prefix spreadsheet formula starters so exported highlights are not executed as formulas.
  const guarded = /^\s*[=+\-@]/.test(value) || /^[\t\r]/.test(value) ? `'${value}` : value
  if (/[",\n\r]/.test(guarded)) return `"${guarded.replace(/"/g, '""')}"`
  return guarded
}

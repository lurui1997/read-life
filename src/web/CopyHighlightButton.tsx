import { useEffect, useState } from 'react'

export function highlightClipboardText(markText: string, title: string): string {
  const quote = markText.replace(/\r\n/g, '\n').trim()
  return `${quote}\n\n——${bookTitle(title)}`
}

function bookTitle(title: string): string {
  const trimmed = title.trim()
  if (!trimmed) return '《未命名》'
  if (trimmed.startsWith('《') && trimmed.endsWith('》')) return trimmed
  return `《${trimmed}》`
}

export function CopyHighlightButton({ markText, title }: { markText: string; title: string }) {
  const [notice, setNotice] = useState<'copied' | 'failed' | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 1600)
    return () => window.clearTimeout(timer)
  }, [notice, tick])

  function onCopy(event: { preventDefault(): void; stopPropagation(): void }) {
    event.preventDefault()
    event.stopPropagation()
    const text = highlightClipboardText(markText, title)
    void copyPlainText(text).then((ok) => {
      setNotice(ok ? 'copied' : 'failed')
      setTick((value) => value + 1)
    })
  }

  const label = notice === 'copied' ? '已复制' : notice === 'failed' ? '未能复制' : '复制'
  return (
    <button
      type="button"
      className={notice === 'failed' ? 'copy-highlight is-failed' : 'copy-highlight'}
      aria-live="polite"
      onClick={onCopy}
    >
      {label}
    </button>
  )
}

export function copyPlainText(text: string): Promise<boolean> {
  const clipboard = navigator.clipboard
  if (clipboard?.writeText) {
    return clipboard.writeText(text).then(() => true).catch(() => copyWithSelection(text))
  }
  return Promise.resolve(copyWithSelection(text))
}

function copyWithSelection(text: string): boolean {
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.top = '0'
  area.style.left = '0'
  area.style.width = '1px'
  area.style.height = '1px'
  area.style.opacity = '0'
  document.body.appendChild(area)
  area.focus()
  area.select()
  area.setSelectionRange(0, area.value.length)
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  } finally {
    area.remove()
  }
  return ok
}

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { YEAR_RULE } from '../src/shared/review'
import type { ReviewBoard } from '../src/web/api'
import { ReviewScreen } from '../src/web/ReviewPage'

const best = '夜深的时候他把窗打开，让外面的风慢慢走进来。'
const alt = '她把信收回抽屉，没有再提起这件事。'
const other = '海面忽然静了下来，灯塔却还亮着。'

function board(): ReviewBoard {
  return {
    year: 2026,
    years: [2026, 2025],
    timeZone: 'Asia/Shanghai',
    rule: YEAR_RULE,
    withoutSentence: 2,
    drafts: [{ id: 'd1', year: 2026, theme: '文学', updatedAt: '2026-06-01T00:00:00.000Z' }],
    themes: [{
      key: '文学',
      label: '文学',
      books: [
        {
          bookId: 'a',
          title: '窗边',
          author: '作者',
          theme: '文学',
          readUpdateTime: 10,
          candidates: [
            { bookmarkId: 'best', chapterUid: 1, markText: best },
            { bookmarkId: 'next', chapterUid: 2, markText: alt },
          ],
        },
        {
          bookId: 'b',
          title: '灯塔',
          author: '',
          theme: '文学',
          readUpdateTime: 9,
          candidates: [{ bookmarkId: 'b1', chapterUid: 1, markText: other }],
        },
      ],
    }],
  }
}

function render(picks: Record<string, string[]>, dropped: string[] = []) {
  return renderToStaticMarkup(createElement(ReviewScreen, {
    board: board(),
    themeKey: '文学',
    picks,
    dropped,
    themeName: '文学',
    commentary: '今年我把步子放慢。',
    body: '',
    draftId: null,
    error: '',
    status: '',
    pending: false,
    onYear: () => {},
    onTheme: () => {},
    onCycle: () => {},
    onAdd: () => {},
    onDrop: () => {},
    onRestore: () => {},
    onRemoveExtra: () => {},
    onThemeName: () => {},
    onCommentary: () => {},
    onBody: () => {},
    onCompose: () => {},
    onSave: () => {},
    onCopy: () => {},
    onOpenDraft: () => {},
    onDeleteDraft: () => {},
  }))
}

describe('回顾页', () => {
  it('默认每本书只显示一句，并给出换句、主题和复制', () => {
    const html = render({ a: ['best'], b: ['b1'] })
    expect(html).toContain('年度回顾')
    expect(html).toContain(YEAR_RULE)
    expect(html).toContain('aria-pressed="true"')
    expect(html).toContain('>2026<')
    expect(html).toContain(best)
    expect(html).not.toContain(alt)
    expect(html).toContain(other)
    expect(html).toContain('《窗边》')
    expect(html).toContain('>换一句<')
    expect(html).toContain('>再加一句<')
    expect(html).toContain('>放下<')
    expect(html).toContain('>文学 2<')
    expect(html).toContain('复制全文')
    expect(html).toContain('复制短摘')
    expect(html).toContain('不会自动发布')
    expect(html).toContain('今年我把步子放慢。')
    expect(html).toContain('另有 2 本没有能单独成句的划线')
  })

  it('换到另一句、额外加一句或放下之后，页面跟着变', () => {
    expect(render({ a: ['next'], b: ['b1'] })).toContain(alt)
    const added = render({ a: ['best', 'next'], b: ['b1'] })
    expect(added).toContain(best)
    expect(added).toContain(alt)
    expect(added).toContain('去掉这句')
    const dropped = render({ a: ['best'], b: ['b1'] }, ['b'])
    expect(dropped).not.toContain(other)
    expect(dropped).toContain('收回《灯塔》')
  })
})

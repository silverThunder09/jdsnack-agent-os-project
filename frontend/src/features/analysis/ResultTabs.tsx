import { useRef, type KeyboardEvent } from 'react'
import type { ResultItem, ResultTab } from './resultItems'

const resultTabs: { id: ResultTab; label: string }[] = [
  { id: 'responsibilities', label: '주요업무' },
  { id: 'preferred', label: '우대사항' },
  { id: 'requirements', label: '자격요건' },
]

/** 결과 탭. 내용 칸의 id는 `${viewId}-panel`이고, 이름은 `${viewId}-tab-${탭}`을 쓴다. */
export function ResultTabs({ viewId, active, items, onChoose }: {
  viewId: string
  active: ResultTab
  items: Record<ResultTab, ResultItem[]>
  onChoose: (tab: ResultTab) => void
}) {
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])

  function moveTab(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const length = resultTabs.length
    const destinations: Record<string, number> = {
      ArrowRight: (index + 1) % length,
      ArrowLeft: (index + length - 1) % length,
      Home: 0,
      End: length - 1,
    }
    const next = destinations[event.key]
    if (next === undefined) return
    event.preventDefault()
    onChoose(resultTabs[next].id)
    tabRefs.current[next]?.focus()
  }

  return (
    <div className="tabs" role="tablist" aria-label="공고 적합도 결과">
      {resultTabs.map(({ id, label }, index) => (
        <button
          type="button" role="tab" key={id} id={`${viewId}-tab-${id}`}
          ref={(node) => { tabRefs.current[index] = node }}
          aria-controls={`${viewId}-panel`} aria-selected={active === id}
          tabIndex={active === id ? 0 : -1}
          onClick={() => onChoose(id)} onKeyDown={(event) => moveTab(event, index)}
        >
          {label} {items[id].length}
        </button>
      ))}
    </div>
  )
}

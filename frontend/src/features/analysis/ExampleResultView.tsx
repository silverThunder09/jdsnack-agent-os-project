import { useEffect, useId, useRef, useState } from 'react'
import { BackLink, PhoneBar } from '../../components/PhoneBar'
import { usePhone } from '../../hooks/usePhone'
import { exampleJobTitle, exampleMatch, exampleQuestion } from './exampleResult'
import { interviewQuestionDuty } from './interviewQuestions'
import { RequirementsPanel, ResultItemDetail, ResultItemList, ResultPrint } from './ResultMatchContent'
import { resultHeading, resultItems, type ResultTab } from './resultItems'
import { ResultTabs } from './ResultTabs'
import './AnalysisResultView.css'

const items = resultItems(exampleMatch)
const questionDuty = interviewQuestionDuty(exampleQuestion, exampleMatch.responsibilities)

/** 분석하기 전에 결과가 어떻게 나오는지 보여 준다. 요청을 보내지 않으므로 분석 횟수를 쓰지 않는다. */
export function ExampleResultView({ onStart }: { onStart: () => void }) {
  const phone = usePhone()
  const viewId = useId()
  const [tab, setTab] = useState<ResultTab>('responsibilities')
  const [openItem, setOpenItem] = useState<string | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const detailRef = useRef<HTMLDivElement>(null)
  const tabItems = items[tab]
  const selected = tabItems.find(({ item }) => item === openItem) ?? (phone ? undefined : tabItems[0])

  useEffect(() => { headingRef.current?.focus() }, [])
  useEffect(() => {
    if (phone && openItem) detailRef.current?.querySelector('h2')?.focus()
  }, [phone, openItem])

  const startButton = <div className="dock">
    <button type="button" className="cta-button" onClick={onStart}>내 공고로 분석하기</button>
  </div>
  const detail = selected && tab !== 'requirements' && (
    <div ref={detailRef} className="page__grow">
      <ResultItemDetail tab={tab} item={selected} question={selected.item === questionDuty ? exampleQuestion : undefined} />
    </div>
  )

  if (phone && detail) {
    return (
      <section className="page result-page" aria-label="예시 결과">
        <PhoneBar title="예시" onBack={() => setOpenItem(null)} />
        {detail}
        {startButton}
      </section>
    )
  }

  return (
    <section className="page result-page" aria-label="예시 결과">
      <PhoneBar title="예시" onBack={onStart} />
      <BackLink label="새 분석" onClick={onStart} />
      <header className="page__head">
        <div>
          <p className="caption">예시 · {exampleJobTitle}</p>
          <h1 ref={headingRef} tabIndex={-1} aria-live="polite">{resultHeading(tab, tabItems, exampleMatch)}</h1>
          <p className="page-sub">지어낸 공고와 이력서로 만든 예시예요. 분석 횟수를 쓰지 않아요.</p>
        </div>
        {!phone && startButton}
      </header>
      <ResultTabs viewId={viewId} active={tab} items={items} onChoose={(next) => { setOpenItem(null); setTab(next) }} />
      <div className="result-page__panel page__grow" id={`${viewId}-panel`} role="tabpanel"
        aria-labelledby={`${viewId}-tab-${tab}`} tabIndex={0}>
        {tab === 'requirements'
          ? <RequirementsPanel match={exampleMatch} items={tabItems} />
          : <div className="columns">
            <div className="columns__list">
              <ResultItemList items={tabItems} selected={selected} editCount={() => 0} onSelect={({ item }) => setOpenItem(item)} />
            </div>
            {!phone && <div className="columns__main columns__main--sticky">{detail}</div>}
          </div>}
      </div>
      {phone && startButton}
      <ResultPrint title="예시 결과" match={exampleMatch} />
    </section>
  )
}

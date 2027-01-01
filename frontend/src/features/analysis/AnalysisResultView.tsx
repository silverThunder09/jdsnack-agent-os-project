import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { LineIcon } from '../../components/LineIcon'
import { PhoneBar } from '../../components/PhoneBar'
import { usePhone } from '../../hooks/usePhone'
import type { InterviewQuestion, ResultState, SentenceEdit } from '../../types/diagnosis'
import { AnalysisProgress, type AnalysisRunInfo } from './AnalysisProgress'
import type { AnalysisProgressState } from './analysisProgressState'
import { interviewQuestionDuty } from './interviewQuestions'
import { RequirementsPanel, ResultItemDetail, ResultItemList, ResultPrint } from './ResultMatchContent'
import { resultHeading, resultItems, type ResultItem, type ResultTab } from './resultItems'
import { SentenceFix } from './SentenceFix'
import type { exportSentences, SentenceEditState, SentenceEditStates, SentenceFills } from './sentenceEdits'
import './AnalysisResultView.css'

const resultTabs: { id: ResultTab; label: string }[] = [
  { id: 'responsibilities', label: '주요업무' },
  { id: 'preferred', label: '우대사항' },
  { id: 'requirements', label: '자격요건' },
]

export interface SentenceFixing {
  status: 'idle' | 'loading' | 'success' | 'error'
  edits?: SentenceEdit[]
  /** 인쇄에 담을 문장. 빈칸이 남은 문장은 빠져 있다. */
  exported?: ReturnType<typeof exportSentences>
  fills: SentenceFills
  message?: string
  states: SentenceEditStates
  /** 지금 고치고 있는 문장. 없으면 결과를 읽는 중이다. */
  index: number | null
  /** 이력서에서 위치를 찾아 바꿔 넣을 수 있는 문장 순번. */
  applicable: ReadonlySet<number>
  /** 큰 버튼에 쓸 말. 고칠 문장이 남아 있지 않으면 없다. */
  startLabel?: string
  start: () => void
  select: (index: number | null) => void
  fill: (blankIndex: number, value: string) => void
  decide: (state: SentenceEditState) => void
  undo: () => void
  next: () => void
  hasNext: boolean
}

interface AnalysisResultViewProps {
  previewResult: ResultState
  analysisProgress: AnalysisProgressState
  runInfo: AnalysisRunInfo
  remainingAnalysisCount?: number
  jobTitle: string
  resultRef: RefObject<HTMLElement | null>
  hasResume: boolean
  fixing: SentenceFixing
  questions?: InterviewQuestion[]
  onOpenQuestions: () => void
  onOpenCoverLetter: () => void
  onOpenResume: () => void
  onExport: () => void
  onPrint: () => void
  onNewAnalysis: () => void
  onGoHome: () => void
}

export function AnalysisResultView({
  previewResult, analysisProgress, runInfo, remainingAnalysisCount, jobTitle, resultRef, hasResume, fixing, questions,
  onOpenQuestions, onOpenCoverLetter, onOpenResume, onExport, onPrint, onNewAnalysis, onGoHome,
}: AnalysisResultViewProps) {
  const phone = usePhone()
  const viewId = useId()
  const [chosenTab, setChosenTab] = useState<ResultTab>('responsibilities')
  const [openItem, setOpenItem] = useState<string | null>(null)
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])
  const detailRef = useRef<HTMLDivElement>(null)
  const match = previewResult.matchPreview
  const { edits, index: fixIndex } = fixing
  const edit = fixIndex === null ? undefined : edits?.[fixIndex]
  // 문장 고치기는 주요업무에 붙어 있으므로 고치는 동안에는 주요업무 탭을 보여 준다.
  const activeTab = edit ? 'responsibilities' : chosenTab
  const items = match ? resultItems(match) : undefined
  const tabItems = items?.[activeTab] ?? []
  const editedDuty = edit?.responsibility?.trim()
  const selected = edit
    ? tabItems.find(({ item }) => item.trim() === editedDuty)
    : tabItems.find(({ item }) => item === openItem) ?? (phone ? undefined : tabItems[0])
  const detailOpenOnPhone = phone && Boolean(edit || (openItem && selected))

  useEffect(() => {
    if (phone && openItem) detailRef.current?.querySelector('h2')?.focus()
  }, [phone, openItem])

  if (analysisProgress.status === 'running' || (!match && !hasResume)) {
    return (
      <section className="page result-page" aria-label="분석 결과" ref={resultRef} tabIndex={-1}>
        <PhoneBar onBack={analysisProgress.status === 'running' ? undefined : onGoHome} />
        <div className="page__narrow page__grow"><AnalysisProgress state={analysisProgress} info={runInfo} /></div>
        {analysisProgress.status !== 'running' && <div className="dock">
          <button type="button" className="cta-button" onClick={onNewAnalysis}>새 분석 시작</button>
        </div>}
      </section>
    )
  }

  const editsFor = (entry: ResultItem) => (activeTab === 'responsibilities' ? edits ?? [] : [])
    .flatMap(({ responsibility }, index) => (responsibility?.trim() === entry.item.trim() ? [index] : []))

  function chooseTab(tab: ResultTab) {
    fixing.select(null)
    setOpenItem(null)
    setChosenTab(tab)
  }

  function chooseItem(entry: ResultItem) {
    setOpenItem(entry.item)
    if (activeTab !== chosenTab) setChosenTab(activeTab)
    fixing.select(editsFor(entry)[0] ?? null)
  }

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
    chooseTab(resultTabs[next].id)
    tabRefs.current[next]?.focus()
  }

  const canExport = Boolean(match || edits)
  const startButton = hasResume && fixing.startLabel && (
    <button type="button" className="cta-button" disabled={fixing.status === 'loading'} onClick={fixing.start}>{fixing.startLabel}</button>
  )
  const fixNotice = <>
    {fixing.status === 'loading' && <p className="caption" role="status">이력서에서 고칠 문장을 찾고 있어요.</p>}
    {fixing.status === 'error' && <p className="form-error" role="alert">고칠 문장을 불러오지 못했어요. {fixing.message}</p>}
    {fixing.status === 'success' && edits?.length === 0 && <p className="caption" role="status">고칠 문장이 없어요.</p>}
  </>
  const fixCard = edit && fixIndex !== null && edits && (
    <SentenceFix edit={edit} index={fixIndex} total={edits.length} verdict={selected?.verdict}
      values={fixing.fills[fixIndex]} onFill={fixing.fill}
      state={fixing.states[fixIndex]} canApply={fixing.applicable.has(fixIndex) && Boolean(edit.improved.trim())}
      hasNext={fixing.hasNext} onDecide={fixing.decide} onUndo={fixing.undo} onNext={fixing.next} />
  )
  const question = selected && questions?.find((entry) => interviewQuestionDuty(entry, match?.responsibilities) === selected.item.trim())
  const detail = fixCard || (selected && activeTab !== 'requirements' && (
    <div ref={detailRef} className="page__grow">
      <ResultItemDetail tab={activeTab} item={selected} question={question} onPrepareAnswer={onOpenQuestions} />
    </div>
  ))

  if (detailOpenOnPhone) {
    return (
      <section className="page result-page" aria-label="분석 결과" ref={resultRef} tabIndex={-1}>
        <PhoneBar title={edit && edits ? `${(fixIndex ?? 0) + 1} / ${edits.length}` : ''}
          onBack={() => { fixing.select(null); setOpenItem(null) }}
          action={edit && <button type="button" className="link-button" onClick={onOpenResume}>이력서</button>} />
        {detail}
        {!edit && fixNotice}
        {!edit && startButton && <div className="dock">{startButton}</div>}
      </section>
    )
  }

  const links = [
    { label: '면접 예상 질문', note: questions?.length ? `질문 ${questions.length}개를 만들었어요` : '근거가 약한 업무부터 물어봐요', show: hasResume, onClick: onOpenQuestions },
    { label: '자기소개서 초안', note: '이력서에 있는 내용만으로 써요', show: hasResume, onClick: onOpenCoverLetter },
    { label: '이력서', note: '지금 이력서와 고친 이력서를 봐요', show: hasResume, onClick: onOpenResume },
    { label: '내보내기', show: canExport, onClick: onExport },
    { label: '인쇄', show: canExport, onClick: onPrint },
    { label: '다른 공고로 새 분석', note: remainingAnalysisCount === undefined ? undefined : `오늘 ${remainingAnalysisCount}번 남음`, show: true, onClick: onNewAnalysis },
  ].filter(({ show }) => show)
  const heading = match && items
    ? resultHeading(activeTab, items[activeTab], match)
    : '공고 적합도를 확인하지 못했어요'

  return (
    <section className="page result-page" aria-label="분석 결과" ref={resultRef} tabIndex={-1}>
      <PhoneBar onBack={onGoHome} />
      <header className="page__head">
        <div>
          <p className="caption">{jobTitle}</p>
          <h1 aria-live="polite">{heading}</h1>
        </div>
        {!phone && <div className="page__links">
          {links.map(({ label, onClick }) => <button key={label} type="button" className="link-button" onClick={onClick}>{label}</button>)}
        </div>}
      </header>
      {match?.experience?.warning && <p className="result-warning" role="status">
        <span className="chip chip--gray">확인 필요</span> {match.experience.warning}
      </p>}
      {match && items ? <>
        <div className="tabs" role="tablist" aria-label="공고 적합도 결과">
          {resultTabs.map(({ id, label }, index) => (
            <button
              type="button" role="tab" key={id} id={`${viewId}-tab-${id}`}
              ref={(node) => { tabRefs.current[index] = node }}
              aria-controls={`${viewId}-panel`} aria-selected={activeTab === id}
              tabIndex={activeTab === id ? 0 : -1}
              onClick={() => chooseTab(id)} onKeyDown={(event) => moveTab(event, index)}
            >
              {label} {items[id].length}
            </button>
          ))}
        </div>
        <div className="result-page__panel page__grow" id={`${viewId}-panel`} role="tabpanel"
          aria-labelledby={`${viewId}-tab-${activeTab}`} tabIndex={0}>
          {activeTab === 'requirements'
            ? <RequirementsPanel match={match} items={tabItems} />
            : tabItems.length === 0
              ? <p className="page-sub">{activeTab === 'preferred' ? '표시할 우대사항이 없어요.' : '표시할 주요업무가 없어요.'}</p>
              : <div className="columns">
                <div className="columns__list">
                  <ResultItemList items={tabItems} selected={selected} editCount={(entry) => editsFor(entry).length} onSelect={chooseItem} />
                  {phone && activeTab === 'preferred' && <p className="caption">우대사항은 없어도 지원할 수 있어요. 해 본 일이 있는데 빠졌다면 이력서에 적어 주세요.</p>}
                </div>
                {!phone && <div className="columns__main columns__main--sticky">
                  {detail}
                  {!edit && fixNotice}
                  {!edit && startButton && <div className="dock">{startButton}</div>}
                </div>}
              </div>}
          {!phone && (activeTab === 'requirements' || tabItems.length === 0) && <>
            {fixCard || <>{fixNotice}{startButton && <div className="dock">{startButton}</div>}</>}
          </>}
        </div>
      </> : <>
        <p role="alert" className="form-error">{previewResult.message}</p>
        {!phone && (fixCard || <>{fixNotice}{startButton && <div className="dock">{startButton}</div>}</>)}
      </>}
      {phone && <section className="result-more" aria-labelledby={`${viewId}-more`}>
        <h2 id={`${viewId}-more`}>이 결과로 더 할 수 있어요</h2>
        <ul className="pick-list">
          {links.map(({ label, note, onClick }) => <li key={label}>
            <button type="button" onClick={onClick}>
              <span className="line-list__text"><strong>{label}</strong>{note && <small>{note}</small>}</span>
              <LineIcon name="next" />
            </button>
          </li>)}
        </ul>
      </section>}
      {phone && <>
        {fixNotice}
        {startButton && <div className="dock">{startButton}</div>}
      </>}
      <ResultPrint title={match?.headline || match?.summary || '분석 결과'} match={match} edits={fixing.exported?.edits}
        unfilledCount={fixing.exported?.unfilledCount} />
    </section>
  )
}

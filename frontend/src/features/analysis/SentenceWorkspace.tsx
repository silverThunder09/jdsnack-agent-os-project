import { Fragment, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { applySentenceEdits, locateSentenceEdits, type SentenceLocation } from './sentenceEdits'
import { receiveSentenceWorkspace, type SentenceWorkspaceData } from './sentenceWorkspaceTransfer'
import './SentenceWorkspace.css'

const tabs = ['문장 카드', '내 이력서', '고친 이력서'] as const
type EditState = 'applied' | 'skipped'

function MarkedResume({ text, locations, selected, onSelect }: {
  text: string
  locations: SentenceLocation[]
  selected: number | undefined
  onSelect: (index: number) => void
}) {
  return <>
    {locations.map(({ start, end, index }, position) => {
      const before = text.slice(locations[position - 1]?.end ?? 0, start)
      return <Fragment key={index}>
        {before}<mark>{text.slice(start, end)}</mark>{' '}
        <button type="button" className="sentence-number" aria-label={`${index + 1}번 카드로 이동`}
          aria-current={selected === index || undefined} onClick={() => onSelect(index)}>{index + 1}</button>
      </Fragment>
    })}
    {text.slice(locations.at(-1)?.end ?? 0)}
  </>
}

function SentenceEditor({ resumeText, resumeName, jobTitle, edits }: SentenceWorkspaceData) {
  const id = useId()
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])
  const cardHeading = useRef<HTMLHeadingElement>(null)
  const focusCard = useRef(false)
  const [tab, setTab] = useState(0)
  const [showRevised, setShowRevised] = useState(false)
  const [filter, setFilter] = useState('')
  const [selected, setSelected] = useState(0)
  const [editStates, setEditStates] = useState<Partial<Record<number, EditState>>>({})
  const [notice, setNotice] = useState('')

  const locations = useMemo(() => locateSentenceEdits(resumeText, edits), [resumeText, edits])
  const revised = applySentenceEdits(resumeText, locations, edits, editStates)
  const improvements = edits.map(({ improved }) => improved).filter((text) => text.trim())
  const duties = new Map<string, number>()
  const visibleIndices: number[] = []
  edits.forEach(({ responsibility }, index) => {
    const duty = responsibility?.trim()
    if (duty) duties.set(duty, (duties.get(duty) ?? 0) + 1)
    if (!filter || duty === filter) visibleIndices.push(index)
  })
  const position = visibleIndices.indexOf(selected)
  const edit = edits[selected]
  const canApply = locations.some(({ index }) => index === selected) && Boolean(edit?.improved.trim())

  useEffect(() => {
    if (focusCard.current) {
      focusCard.current = false
      cardHeading.current?.focus()
    }
  }, [selected, tab, filter])

  function selectSentence(index: number) {
    setNotice('')
    setSelected(index)
  }

  function selectFromResume(index: number) {
    focusCard.current = selected !== index || tab !== 0 || Boolean(filter)
    setTab(0)
    setFilter('')
    selectSentence(index)
    if (!focusCard.current) cardHeading.current?.focus()
  }

  function changeFilter(duty: string) {
    setFilter(duty)
    selectSentence(duty ? edits.findIndex(({ responsibility }) => responsibility?.trim() === duty) : 0)
  }

  function moveTab(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const destinations: Record<string, number> = {
      ArrowRight: (index + 1) % tabs.length,
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }
    const next = destinations[event.key]
    if (next === undefined) return
    event.preventDefault()
    setTab(next)
    tabRefs.current[next]?.focus()
  }

  async function copy(text: string, message: string) {
    try {
      await navigator.clipboard.writeText(text)
      setNotice(message)
    } catch {
      setNotice('복사하지 못했어요. 브라우저의 클립보드 권한을 확인해 주세요.')
    }
  }

  const copyResume = () => void copy(revised, '이력서 전체를 복사했어요.')

  return <main className="sentence-workspace">
    <header className="sentence-workspace__header">
      <div className="sentence-workspace__identity">
        <h1>문장 첨삭</h1>
        <p title={`${jobTitle} · ${resumeName}`}>{jobTitle} · {resumeName}</p>
      </div>
      <div className="sentence-workspace__actions">
        <button type="button" className="ghost-button sentence-desktop" onClick={copyResume} disabled={!revised}>이력서 전체 복사</button>
        <button type="button" className="ghost-button sentence-desktop" disabled={!improvements.length}
          onClick={() => void copy(improvements.join('\n'), '고친 문장을 복사했어요.')}>고친 문장 {improvements.length}개 복사</button>
        <button type="button" className="ghost-button" onClick={() => window.close()}>창 닫기</button>
      </div>
    </header>
    <div className="sentence-workspace__intro sentence-desktop">
      <p>공고의 주요업무 표현에 맞춰 {edits.length}문장을 고쳤어요. 사실은 바꾸지 않았어요.</p>
      <div className="sentence-workspace__actions" role="group" aria-label="이력서 보기 방식">
        <button type="button" className="ghost-button" aria-pressed={!showRevised} onClick={() => setShowRevised(false)}>고칠 곳 보기</button>
        <button type="button" className="ghost-button" aria-pressed={showRevised} onClick={() => setShowRevised(true)}>고친 이력서 보기</button>
      </div>
    </div>
    <div className="sentence-workspace__tabs" role="tablist" aria-label="문장 첨삭 화면">
      {tabs.map((label, index) => <button type="button" role="tab" key={label} id={`${id}-tab-${index}`}
        aria-controls={`${id}-panel-${index}`} aria-selected={tab === index} tabIndex={tab === index ? 0 : -1}
        ref={(node) => { tabRefs.current[index] = node }} onClick={() => setTab(index)}
        onKeyDown={(event) => moveTab(event, index)}>{label}</button>)}
    </div>

    <div className="sentence-workspace__panels">
      <section className="sentence-panel sentence-resume" role="tabpanel" aria-labelledby={`${id}-tab-1`}
        id={`${id}-panel-1`} data-mobile-hidden={tab !== 1} data-desktop-hidden={showRevised}>
        <h2 className="sentence-desktop">내 이력서</h2>
        <div className="sentence-resume__text" tabIndex={0}>
          {resumeText ? <MarkedResume text={resumeText} locations={locations} selected={selected} onSelect={selectFromResume} />
            : '이력서 원문을 확인할 수 없어요.'}
        </div>
      </section>
      <section className="sentence-panel sentence-resume" role="tabpanel" aria-labelledby={`${id}-tab-2`}
        id={`${id}-panel-2`} data-mobile-hidden={tab !== 2} data-desktop-hidden={!showRevised}>
        <h2 className="sentence-desktop">고친 이력서</h2>
        <div className="sentence-resume__text" tabIndex={0}>{revised || '이력서 원문을 확인할 수 없어요.'}</div>
        <footer className="sentence-panel__footer sentence-phone">
          <button type="button" className="cta-button" onClick={copyResume} disabled={!revised}>이력서 전체 복사</button>
        </footer>
      </section>
      <section className="sentence-panel sentence-editor" role="tabpanel" aria-labelledby={`${id}-tab-0`}
        id={`${id}-panel-0`} data-mobile-hidden={tab !== 0}>
        <div className="sentence-editor__controls">
          <h2 ref={cardHeading} tabIndex={-1} aria-live="polite">
            {edit ? `고칠 문장 ${visibleIndices.length}개 중 ${position + 1}번` : '첨삭할 문장이 없습니다.'}
          </h2>
          {edit && <div className="sentence-editor__strip" role="group" aria-label="문장 번호">
            {visibleIndices.map((index) => <button type="button" className="sentence-number" key={index}
              aria-label={`${index + 1}번 문장`} aria-pressed={selected === index}
              onClick={() => selectSentence(index)}>{index + 1}</button>)}
          </div>}
          {duties.size > 0 && <div className="sentence-editor__strip" role="group" aria-label="주요업무 필터">
            <button type="button" className="ghost-button" aria-pressed={!filter} onClick={() => changeFilter('')}>전체 {edits.length}</button>
            {[...duties].map(([duty, count]) => <button type="button" className="ghost-button" key={duty}
              aria-pressed={filter === duty} onClick={() => changeFilter(duty)}>{duty} {count}</button>)}
          </div>}
        </div>
        <div className="sentence-editor__content" key={selected} tabIndex={0} aria-label="첨삭 내용">
          {edit && <article className="sentence-editor__card">
            {edit.responsibility?.trim() && <p className="sentence-editor__chip">주요업무 · {edit.responsibility.trim()}</p>}
            <h3>지금 문장</h3><p>{edit.original || '(내용 없음)'}</p>
            <h3>고친 문장</h3><p>{edit.improved || '(내용 없음)'}</p>
            <h3>고친 이유</h3><p>{edit.reason || '(내용 없음)'}</p>
            {editStates[selected] === 'applied' && <p className="sentence-editor__state">이력서에 반영했어요.</p>}
            {editStates[selected] === 'skipped' && <p className="sentence-editor__state">건너뛴 문장이에요.</p>}
            {!canApply && edit.improved.trim() && <p className="sentence-editor__hint">원문에서 위치를 확인할 수 없어 복사만 할 수 있어요.</p>}
            <div className="sentence-workspace__actions">
              <button type="button" className="cta-button" disabled={!canApply} onClick={() => {
                setEditStates({ ...editStates, [selected]: editStates[selected] === 'applied' ? undefined : 'applied' })
                setNotice(editStates[selected] === 'applied' ? '반영을 취소했어요.' : '이력서에 문장을 반영했어요.')
              }}>{editStates[selected] === 'applied' ? '반영 취소' : '이 문장 반영'}</button>
              <button type="button" className="ghost-button" disabled={!edit.improved.trim()}
                onClick={() => void copy(edit.improved, '문장을 복사했어요.')}>복사</button>
              <button type="button" className="ghost-button" onClick={() => {
                setEditStates({ ...editStates, [selected]: 'skipped' })
                if (position < visibleIndices.length - 1) {
                  focusCard.current = true
                  selectSentence(visibleIndices[position + 1])
                }
                setNotice(`${selected + 1}번 문장을 건너뛰었어요.`)
              }}>건너뛰기</button>
            </div>
          </article>}
        </div>
        {edit && <footer className="sentence-panel__footer">
          <p className="sentence-desktop">왼쪽 이력서에서 번호를 눌러도 이 자리에서 바뀌어요. 문장이 많아져도 오른쪽은 늘어나지 않아요.</p>
          <button type="button" className="ghost-button" aria-label="이전 문장" disabled={position <= 0}
            onClick={() => selectSentence(visibleIndices[position - 1])}>이전</button>
          <button type="button" className="ghost-button" aria-label="다음 문장" disabled={position >= visibleIndices.length - 1}
            onClick={() => selectSentence(visibleIndices[position + 1])}>다음</button>
        </footer>}
      </section>
    </div>
    <p className="sentence-workspace__status" role="status">{notice}</p>
  </main>
}

export function SentenceWorkspace() {
  const [state, setState] = useState<SentenceWorkspaceState>(() => window.opener
    ? { status: 'waiting' }
    : { status: 'error', message: '분석 결과 화면에서 문장 첨삭을 다시 열어 주세요.' })

  useEffect(() => {
    if (!window.opener) return
    return receiveSentenceWorkspace((data, error) => {
      setState(data
        ? { status: 'ready', data }
        : { status: 'error', message: error ?? '분석 결과 화면에서 문장 첨삭을 다시 열어 주세요.' })
    })
  }, [])

  if (state.status === 'ready') return <SentenceEditor {...state.data} />
  return <main className="sentence-workspace sentence-workspace--empty">
    <header className="sentence-workspace__header">
      <h1>문장 첨삭</h1>
      <button type="button" className="ghost-button" onClick={() => window.close()}>창 닫기</button>
    </header>
    <p role="status">{state.status === 'waiting'
      ? '문장 첨삭 결과를 불러오는 중이에요. 잠시만 기다려 주세요.'
      : state.message}</p>
  </main>
}

type SentenceWorkspaceState =
  | { status: 'waiting' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: SentenceWorkspaceData }

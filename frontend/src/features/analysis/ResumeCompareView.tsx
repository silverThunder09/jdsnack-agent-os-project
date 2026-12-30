import { useState } from 'react'
import { BackLink, PhoneBar } from '../../components/PhoneBar'
import { useCopy } from '../../hooks/useCopy'
import { usePhone } from '../../hooks/usePhone'
import type { SentenceEdit } from '../../types/diagnosis'
import {
  originalSegments, revisedSegments, type ResumeSegment, type SentenceEditStates, type SentenceLocation,
} from './sentenceEdits'

function ResumeText({ segments, tone, onSelect }: {
  segments: ResumeSegment[]
  tone: 'before' | 'after'
  onSelect: (index: number) => void
}) {
  return (
    <div className="resume-text">
      {segments.map(({ text, index }, position) => (index === undefined
        ? <span key={position}>{text}</span>
        // 버튼 요소는 줄 중간에서 꺾이지 않아, 문장이 본문처럼 이어지도록 span에 버튼 역할을 준다.
        : <span key={position} role="button" tabIndex={0} className={`resume-text__mark resume-text__mark--${tone}`}
          onClick={() => onSelect(index)} onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            onSelect(index)
          }}>{text}</span>))}
    </div>
  )
}

export function ResumeCompareView({ resumeText, edits, locations, states, fixLabel, onFix, onSelect, onBack }: {
  resumeText: string
  edits?: SentenceEdit[]
  locations: SentenceLocation[]
  states: SentenceEditStates
  /** 아직 고칠 문장이 남았을 때만 온다. */
  fixLabel?: string
  onFix: () => void
  onSelect: (index: number) => void
  onBack: () => void
}) {
  const phone = usePhone()
  const appliedCount = locations.filter(({ index }) => states[index] === 'applied').length
  const [showRevised, setShowRevised] = useState(appliedCount > 0)
  const { copy, notice } = useCopy()
  const revised = revisedSegments(resumeText, locations, edits ?? [], states)
  const copyRevised = () => void copy(revised.map(({ text }) => text).join(''), '이력서 전체를 복사했어요.')
  const copyButton = <button type="button" className="cta-button" onClick={copyRevised}>
    {appliedCount > 0 ? '고친 이력서 전체 복사' : '이력서 전체 복사'}
  </button>
  const fixButton = fixLabel && <button type="button" className={phone ? 'cta-button' : 'ghost-button'} onClick={onFix}>{fixLabel}</button>
  const before = <ResumeText segments={originalSegments(resumeText, locations)} tone="before" onSelect={onSelect} />
  const after = <ResumeText segments={revised} tone="after" onSelect={onSelect} />
  const beforeHint = locations.length ? '색칠한 문장을 누르면 고칠 수 있어요.' : ''
  const afterHint = appliedCount ? '파란 문장이 바뀐 곳이에요.' : '아직 반영한 문장이 없어요.'

  return (
    <section className="page resume-compare" aria-label="이력서">
      <PhoneBar title="이력서" onBack={onBack} />
      <BackLink label="분석 결과" onClick={onBack} />
      <header className="page__head">
        <div className="phone-hidden-heading">
          <h1>{appliedCount ? `${appliedCount}문장을 반영했어요` : '내 이력서'}</h1>
          <p className="page-sub">{appliedCount ? '바뀐 문장을 누르면 다시 고칠 수 있어요.' : '고칠 문장을 반영하면 오른쪽에 고친 이력서가 나와요.'}</p>
        </div>
        {!phone && <div className="dock">{copyButton}{fixButton}</div>}
      </header>
      {phone ? <>
        <div className="tabs" role="group" aria-label="이력서 보기 방식">
          <button type="button" aria-pressed={!showRevised} onClick={() => setShowRevised(false)}>지금 이력서</button>
          <button type="button" aria-pressed={showRevised} onClick={() => setShowRevised(true)}>고친 이력서</button>
        </div>
        <p className="caption">{showRevised ? afterHint : beforeHint}</p>
        <div className="page__grow">{showRevised ? after : before}</div>
        <div className="dock">{showRevised || !fixButton ? copyButton : fixButton}</div>
      </> : (
        <div className="columns resume-compare__columns">
          <section className="columns__main" aria-labelledby="resume-before">
            <div className="resume-compare__title"><h2 id="resume-before">지금 이력서</h2><small>{beforeHint}</small></div>
            {before}
          </section>
          <section className="columns__main" aria-labelledby="resume-after">
            <div className="resume-compare__title"><h2 id="resume-after">고친 이력서</h2><small>{afterHint}</small></div>
            {after}
          </section>
        </div>
      )}
      <p className="copy-notice" role="status">{notice}</p>
    </section>
  )
}

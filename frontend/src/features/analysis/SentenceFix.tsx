import { useEffect, useRef } from 'react'
import { useCopy } from '../../hooks/useCopy'
import type { SentenceEdit } from '../../types/diagnosis'
import type { Verdict } from './jdSectionContent'
import { VerdictChip } from './ResultMatchContent'
import type { SentenceEditState } from './sentenceEdits'

interface SentenceFixProps {
  edit: SentenceEdit
  index: number
  total: number
  verdict?: Verdict
  state?: SentenceEditState
  /** 이력서에서 원문 위치를 하나로 정하지 못하면 바꿔 넣을 수 없어 복사만 할 수 있다. */
  canApply: boolean
  hasNext: boolean
  onDecide: (state: SentenceEditState) => void
  onUndo: () => void
  onNext: () => void
}

/** 결과 옆에서 문장 하나를 고치는 칸. */
export function SentenceFix({
  edit, index, total, verdict, state, canApply, hasNext, onDecide, onUndo, onNext,
}: SentenceFixProps) {
  const headingRef = useRef<HTMLHeadingElement>(null)
  const { copy, notice } = useCopy()

  useEffect(() => { headingRef.current?.focus() }, [index])

  return (
    <section className="sentence-fix page__grow" aria-label="문장 고치기">
      <div className="result-detail">
        {verdict && <VerdictChip verdict={verdict} />}
        <h2 ref={headingRef} tabIndex={-1}>{edit.responsibility?.trim() || '이력서 문장 고치기'}</h2>
        <section>
          <h3>지금 내 문장</h3>
          <p className="sentence-fix__original">{edit.original || '(내용 없음)'}</p>
          {edit.reason.trim() && <p className="caption sentence-fix__reason">{edit.reason}</p>}
        </section>
        <section>
          <h3>이렇게 바꿔 보세요</h3>
          <p className="sentence-fix__improved">{edit.improved || '(내용 없음)'}</p>
          <p className="caption">AI가 쓴 문장이에요. 실제로 한 일과 맞는지 확인하고 반영해 주세요.</p>
        </section>
        {state === 'applied' && <p className="sentence-fix__state">이력서에 반영한 문장이에요.</p>}
        {state === 'skipped' && <p className="caption">건너뛴 문장이에요.</p>}
        {!canApply && <p className="caption">이력서에서 이 문장의 위치를 찾지 못해 복사만 할 수 있어요.</p>}
        <p className="copy-notice" role="status">{notice}</p>
      </div>
      <div className="dock dock--reverse" role="group" aria-label="문장 고치기 버튼">
        {state === 'applied' ? <>
          <button type="button" className="cta-button" onClick={onNext}>{hasNext ? '다음 문장' : '고친 이력서 보기'}</button>
          <button type="button" className="ghost-button" onClick={onUndo}>반영 취소</button>
        </> : <>
          {canApply
            ? <button type="button" className="cta-button" onClick={() => onDecide('applied')}>{hasNext ? '반영하고 다음' : '반영하고 마치기'}</button>
            : <button type="button" className="cta-button" disabled={!edit.improved.trim()}
              onClick={() => void copy(edit.improved, '문장을 복사했어요.')}>문장 복사</button>}
          <button type="button" className="ghost-button" onClick={() => onDecide('skipped')}>건너뛰기</button>
        </>}
        <span className="caption wide-only">고칠 문장 {total}개 중 {index + 1}번째</span>
      </div>
    </section>
  )
}

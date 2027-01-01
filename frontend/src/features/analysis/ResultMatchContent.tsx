import { useState } from 'react'
import { LineIcon } from '../../components/LineIcon'
import type { InterviewQuestion, MatchPreviewResult, SentenceEdit } from '../../types/diagnosis'
import { KeywordList } from './AnalysisPanels'
import { JdSectionDetails } from './JdSectionDetails'
import { jdSectionContent, type Verdict } from './jdSectionContent'
import type { ResultItem, ResultTab } from './resultItems'

export function VerdictChip({ verdict }: { verdict: Verdict }) {
  return <span className={`chip chip--${verdict[1]}`}>{verdict[0]}</span>
}

function itemNote({ verdict, evidence }: ResultItem, editCount: number): string | undefined {
  if (editCount > 0) return `고칠 문장 ${editCount}개`
  if (evidence.length) return `“${evidence[0]}”`
  return verdict?.[1] === 'no' ? '이력서에서 찾지 못했어요' : undefined
}

export function ResultItemList({ items, selected, editCount, onSelect }: {
  items: ResultItem[]
  selected?: ResultItem
  editCount: (item: ResultItem) => number
  onSelect: (item: ResultItem) => void
}) {
  return (
    <ul className="pick-list">
      {items.map((entry) => {
        const note = itemNote(entry, editCount(entry))
        return (
          <li key={entry.item}>
            <button type="button" aria-current={selected === entry ? 'true' : undefined} onClick={() => onSelect(entry)}>
              <span className="line-list__text"><strong>{entry.item}</strong>{note && <small>{note}</small>}</span>
              {entry.verdict && <VerdictChip verdict={entry.verdict} />}
              <span className="phone-only-inline"><LineIcon name="next" /></span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

export function ResultItemDetail({ tab, item, question, onPrepareAnswer }: {
  tab: Exclude<ResultTab, 'requirements'>
  item: ResultItem
  question?: InterviewQuestion
  /** 없으면 질문만 보여 준다. */
  onPrepareAnswer?: () => void
}) {
  const missing = item.verdict?.[1] === 'no'
  return (
    <div className="result-detail">
      {item.verdict && <VerdictChip verdict={item.verdict} />}
      <h2 tabIndex={-1}>{item.item}</h2>
      {item.evidence.length > 0 && <section>
        <h3>{item.verdict?.[1] === 'mid' ? '지금 내 문장' : '이력서에서 찾은 문장'}</h3>
        {item.evidence.map((quote) => <q key={quote}>{quote}</q>)}
      </section>}
      {missing && <section>
        <h3>이력서에서 찾지 못했어요</h3>
        <p>해 본 일이 있으면 맡은 역할과 결과를 이력서에 적어 주세요. 해 보지 않았다면 그대로 두셔도 돼요.</p>
      </section>}
      {item.advice && <section>
        <h3>이렇게 해 보세요</h3>
        <p>{item.advice}</p>
      </section>}
      {tab === 'preferred' && item.verdict && item.verdict[1] !== 'ok' && <p className="caption">우대사항은 없어도 지원할 수 있어요.</p>}
      {question && <section>
        <h3>면접에서 물어볼 수 있어요</h3>
        <p className="result-detail__question">{question.question}</p>
        {onPrepareAnswer && <button type="button" className="link-button" onClick={onPrepareAnswer}>답변 준비하기</button>}
      </section>}
    </div>
  )
}

export function RequirementsPanel({ match, items }: { match: MatchPreviewResult; items: ResultItem[] }) {
  const [showMore, setShowMore] = useState(false)
  const { techGroups, conditions } = jdSectionContent(match)
  const techList = match.jdSections?.techStack ?? []
  const experience = match.experience
  return (
    <div className="columns result-requirements">
      <div className="columns__main">
        {items.length > 0
          ? <ul className="line-list line-list--open">
            {items.map(({ item, verdict, evidence }) => <li key={item}>
              <span className="line-list__text">{item}{evidence.length > 0 && <small>“{evidence[0]}”</small>}</span>
              {verdict && <VerdictChip verdict={verdict} />}
            </li>)}
          </ul>
          : <p className="page-sub">표시할 자격요건이 없어요.</p>}
        {experience?.status === 'UNKNOWN' && <p className="caption">{experience.resumeMonths === null
          ? '이력서에서 근무 기간을 찾지 못해서 경력은 판단하지 못했어요.'
          : '경력 조건은 판단하지 못했어요.'}</p>}
        {(techGroups.length > 0 || techList.length > 0) && <section className="result-block">
          <h2>기술 스택</h2>
          {techGroups.length ? <dl className="facts">
            {techGroups.map(({ label, items: techs }) => <div key={label}><dt>{label}</dt><dd>{techs.join(', ')}</dd></div>)}
          </dl> : <p>{techList.join(', ')}</p>}
        </section>}
        <section className="result-block">
          <button type="button" className="link-button" aria-expanded={showMore} onClick={() => setShowMore(!showMore)}>
            강점과 보완할 점 {showMore ? '접기' : '더 보기'}
          </button>
          {showMore && <MatchNotes match={match} />}
        </section>
      </div>
      {conditions.length > 0 && <aside className="columns__side result-block" aria-label="공고에 적힌 조건">
        <h2>공고에 적힌 조건</h2>
        <dl className="facts">
          {conditions.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      </aside>}
    </div>
  )
}

function MatchNotes({ match }: { match: MatchPreviewResult }) {
  return (
    <div className="result-notes">
      {([['강점', match.strengths], ['보완할 점', match.gaps], ['제안', match.suggestions]] as const).map(([label, notes]) => (
        notes.length > 0 && <section key={label}><h3>{label}</h3><ul>{notes.map((note) => <li key={note}>{note}</li>)}</ul></section>
      ))}
      <section><h3>누락 키워드</h3><KeywordList items={match.missingKeywords} emptyMessage="누락 키워드가 없습니다." /></section>
    </div>
  )
}

/** 인쇄 전용. 고른 탭과 관계없이 받은 결과를 모두 담고, 화면에서는 숨긴다. */
export function ResultPrint({ title, notice, match, edits, unfilledCount = 0 }: {
  title: string
  /** 실제 결과에 붙이는 생성형 AI 표시. 지어낸 예시에는 넣지 않는다. */
  notice?: string
  match?: MatchPreviewResult
  edits?: SentenceEdit[]
  /** 빈칸이 남아 뺀 문장 수. */
  unfilledCount?: number
}) {
  return (
    <div className="result-print" hidden>
      <h1>{title}</h1>
      {notice && <p>{notice}</p>}
      {match && <>
        <JdSectionDetails match={match} />
        <MatchNotes match={match} />
      </>}
      {edits && <section aria-label="문장 고치기">
        <h2>문장 고치기</h2>
        {edits.length === 0 && !unfilledCount && <p>고칠 문장이 없어요.</p>}
        {edits.map((edit, index) => <dl key={index}>
          <dt>지금 문장</dt><dd>{edit.original || '(내용 없음)'}</dd>
          <dt>고친 문장</dt><dd>{edit.improved || '(내용 없음)'}</dd>
          <dt>고친 이유</dt><dd>{edit.reason || '(내용 없음)'}</dd>
        </dl>)}
        {unfilledCount > 0 && <p>빈칸을 채우지 않은 문장 {unfilledCount}개는 뺐어요.</p>}
      </section>}
    </div>
  )
}

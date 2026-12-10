import type { MatchPreviewResult } from '../../types/diagnosis'
import { KeywordList } from './AnalysisPanels'
import { jdSectionContent, type MatchCount } from './jdSectionContent'

const verdicts = {
  DONE: ['해 봤음', 'success'],
  SIMILAR: ['비슷함', 'warning'],
  NO_EVIDENCE: ['근거 없음', 'danger'],
  MET: ['갖춤', 'success'],
  PARTIAL: ['비슷함', 'warning'],
  NOT_MET: ['근거 없음', 'danger'],
} as const

const requirements = {
  MET: ['충족', 'success'],
  NOT_MET: ['미충족', 'danger'],
  UNKNOWN: ['판단 불가', 'warning'],
} as const

type DisplayItem = {
  item: string
  verdict?: readonly [label: string, tone: string]
  evidence?: string[]
  advice?: string
}

export function MatchCountLabel({ count }: { count?: MatchCount }) {
  if (!count) return null
  if (count.met === undefined) return <small>{count.total}개</small>
  return <small>
    <span className="result-count--desktop">{count.met}/{count.total}</span>
    <span className="result-count--phone">{count.total}개 중 {count.met}개</span>
  </small>
}

function VerdictChip({ verdict }: { verdict: NonNullable<DisplayItem['verdict']> }) {
  return <span className={`result-chip result-chip--${verdict[1]}`}>{verdict[0]}</span>
}

function Evidence({ evidence, showEmpty }: { evidence?: string[]; showEmpty?: boolean }) {
  if (evidence?.length) return evidence.map((quote) => <q key={quote}>{quote}</q>)
  return showEmpty ? <span className="result-muted">이력서에서 찾지 못했어요</span> : null
}

function ItemList({ items, empty }: { items: DisplayItem[]; empty: string }) {
  if (!items.length) return <p className="result-muted">{empty}</p>
  return <ul className="result-items">
    {items.map(({ item, verdict, evidence }) => <li key={item}>
      <strong>{item}</strong>
      {verdict && <VerdictChip verdict={verdict} />}
      {evidence?.length ? <div className="result-items__evidence"><Evidence evidence={evidence} /></div> : null}
    </li>)}
  </ul>
}

export function MatchItems({ kind, match }: { kind: 'responsibilities' | 'preferred'; match: MatchPreviewResult }) {
  if (kind === 'preferred') {
    const items = match.preferred?.length
      ? match.preferred.map(({ item, verdict, evidence }) => ({ item, verdict: verdicts[verdict], evidence }))
      : (match.jdSections?.preferred ?? []).map((item) => ({ item }))
    return <>
      <p className="result-muted">필수 요건은 다들 맞춰 와요. 여기서 차이가 나요.</p>
      <ItemList items={items} empty="표시할 우대사항이 없어요." />
    </>
  }

  if (!match.responsibilities?.length) {
    return <ItemList
      items={(match.jdSections?.responsibilities ?? []).map((item) => ({ item }))}
      empty="표시할 주요업무가 없어요."
    />
  }

  return <>
    <p className="result-muted">회사가 실제로 맡길 일이에요. 업무마다 내 이력서의 근거 문장을 찾았어요.</p>
    <table className="result-duties" role="table" aria-label="공고 주요업무 비교">
      <thead role="rowgroup"><tr role="row">
        <th scope="col" role="columnheader">공고 주요업무</th>
        <th scope="col" role="columnheader">내 이력서 근거</th>
        <th scope="col" role="columnheader">판정</th>
      </tr></thead>
      <tbody role="rowgroup">
        {match.responsibilities.map(({ item, verdict, evidence, advice }) => <tr key={item} role="row">
          <th scope="row" role="rowheader">{item}</th>
          <td role="cell" className="result-duties__evidence">
            <Evidence evidence={evidence} showEmpty />
            {advice && <p>{advice}</p>}
          </td>
          <td role="cell"><VerdictChip verdict={verdicts[verdict]} /></td>
        </tr>)}
      </tbody>
    </table>
  </>
}

export function ConditionsPanel({ match, count }: { match: MatchPreviewResult; count?: MatchCount }) {
  const { techGroups, conditions } = jdSectionContent(match)
  const techList = match.jdSections?.techStack ?? []
  const items = match.requirements?.length
    ? match.requirements.map(({ item, status, evidence }) => ({ item, verdict: requirements[status], evidence }))
    : (match.jdSections?.requirements ?? []).map((item) => ({ item }))
  const unknownExperience = match.experience?.status === 'UNKNOWN'

  return <>
    {!items.length && !techGroups.length && !techList.length && !conditions.length && !unknownExperience
      && <p className="result-muted">표시할 조건과 기술 스택이 없어요.</p>}
    {items.length > 0 && <section className="result-card">
      <div className="result-card__head">
        <h3>자격요건(필수)</h3>
        {count?.met !== undefined && <span>{count.total}개 중 {count.met}개 충족</span>}
      </div>
      <ItemList items={items} empty="" />
    </section>}
    {(techGroups.length > 0 || techList.length > 0) && <section className="result-card">
      <h3>기술 스택</h3>
      {techGroups.length ? <dl className="result-tech">
        {techGroups.map(({ label, items }) => <div key={label}>
          <dt>{label}</dt>
          <dd><KeywordList items={items} /></dd>
        </div>)}
      </dl> : <KeywordList items={techList} />}
    </section>}
    {(conditions.length > 0 || unknownExperience) && <section className="result-card">
      <h3>기본 조건</h3>
      {conditions.length > 0 && <dl className="jd-conditions">
        {conditions.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>}
      {unknownExperience && <p className="result-muted">경력 조건 판단 불가</p>}
    </section>}
    <section className="result-card result-phone-score" aria-label="분석 점수 요약">
      <h3>적합도 점수</h3>
      <strong>{match.matchingScore}점</strong>
    </section>
    <section className="result-card result-legacy-match">
      <h3>공고 적합도 상세</h3>
      <h4>강점</h4>
      <ul>{match.strengths.map((item) => <li key={item}>{item}</li>)}</ul>
      <h4>보완할 점</h4>
      <ul>{match.gaps.map((item) => <li key={item}>{item}</li>)}</ul>
      <h4>제안</h4>
      <ul>{match.suggestions.map((item) => <li key={item}>{item}</li>)}</ul>
      <h4>누락 키워드</h4>
      <KeywordList items={match.missingKeywords} emptyMessage="누락 키워드가 없습니다." />
    </section>
  </>
}

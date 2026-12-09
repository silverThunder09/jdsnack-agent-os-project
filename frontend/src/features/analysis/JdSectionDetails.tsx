import type { MatchPreviewResult } from '../../types/diagnosis'
import { jdSectionContent } from './jdSectionContent'

export function JdSectionDetails({ match, heading: Heading = 'h3' }: {
  match?: MatchPreviewResult
  heading?: 'h3' | 'h4'
}) {
  if (!match) return null
  const { experienceText, lists, techGroups, conditions } = jdSectionContent(match)
  const Subheading = Heading === 'h3' ? 'h4' : 'h5'

  return (
    <>
      {match.headline && <p className="match-detail__headline"><strong>{match.headline}</strong></p>}
      {experienceText && (
        <p className="match-detail__experience" role={match.experience?.warning ? 'status' : undefined}>
          {experienceText}
        </p>
      )}
      {lists.map(({ label, items }) => (
        <section className="detail-card" key={label}>
          <Heading>{label}</Heading>
          <ul>
            {items.map(({ text, verdict, evidence, advice }) => (
              <li key={text}>
                {text}{verdict && <> <strong>({verdict})</strong></>}
                {evidence?.map((quote) => <q className="match-detail__quote" key={quote}>{quote}</q>)}
                {advice && <div>{advice}</div>}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {techGroups.length > 0 && <section className="detail-card">
        <Heading>기술 스택</Heading>
        {techGroups.map(({ label, items }) => (
          <div key={label}>
            <Subheading>{label}</Subheading>
            <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>
          </div>
        ))}
      </section>}
      {conditions.length > 0 && <section className="detail-card">
        <Heading>기본 조건</Heading>
        <dl className="jd-conditions">
          {conditions.map(({ label, value }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>}
    </>
  )
}

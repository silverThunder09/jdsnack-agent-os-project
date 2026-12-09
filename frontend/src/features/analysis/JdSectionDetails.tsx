import type { MatchPreviewResult } from '../../types/diagnosis'
import { jdSectionContent } from './jdSectionContent'

export function JdSectionDetails({ match, heading: Heading = 'h3' }: {
  match?: MatchPreviewResult
  heading?: 'h3' | 'h4'
}) {
  if (!match) return null
  const { lists, conditions } = jdSectionContent(match)

  return (
    <>
      {match.headline && <p className="match-detail__headline"><strong>{match.headline}</strong></p>}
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

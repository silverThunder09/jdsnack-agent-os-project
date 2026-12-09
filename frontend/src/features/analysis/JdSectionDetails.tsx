import type { MatchJdSections } from '../../types/diagnosis'
import { jdSectionContent } from './jdSectionContent'

export function JdSectionDetails({ sections, heading: Heading = 'h3' }: {
  sections?: MatchJdSections
  heading?: 'h3' | 'h4'
}) {
  if (!sections) return null
  const { lists, conditions } = jdSectionContent(sections)

  return (
    <>
      {lists.map(({ label, items }) => (
        <section className="detail-card" key={label}>
          <Heading>{label}</Heading>
          <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>
        </section>
      ))}
      <section className="detail-card">
        <Heading>기본 조건</Heading>
        <dl className="jd-conditions">
          {conditions.map(({ label, value }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  )
}

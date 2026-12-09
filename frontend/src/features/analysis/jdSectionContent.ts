import type { MatchJdSections } from '../../types/diagnosis'

export function jdSectionContent(sections: MatchJdSections) {
  const { basics } = sections
  return {
    lists: [
      { label: '주요업무', items: sections.responsibilities },
      { label: '자격요건(필수)', items: sections.requirements },
      { label: '우대사항', items: sections.preferred },
      { label: '기술 스택', items: sections.techStack },
    ].filter(({ items }) => items.length > 0),
    conditions: [
      { label: '고용형태', value: basics.employmentType },
      { label: '경력 조건', value: basics.experience?.text },
      { label: '근무지', value: basics.location },
      { label: '마감일', value: basics.deadline },
    ].map(({ label, value }) => ({ label, value: value ?? '공고에 없음' })),
  }
}

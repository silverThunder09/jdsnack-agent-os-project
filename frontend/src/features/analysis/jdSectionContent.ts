import type { MatchPreferred, MatchPreviewResult, MatchResponsibility } from '../../types/diagnosis'

const responsibilityLabels: Record<MatchResponsibility['verdict'], string> = {
  DONE: '해 봤음', SIMILAR: '비슷함', NO_EVIDENCE: '근거 없음',
}
const preferredLabels: Record<MatchPreferred['verdict'], string> = {
  MET: '있음', PARTIAL: '일부', NOT_MET: '없음',
}

type SectionItem = { text: string; verdict?: string; evidence?: string[]; advice?: string }

export function jdSectionContent(match: MatchPreviewResult) {
  const sections = match.jdSections
  const basics = sections?.basics
  const responsibilities = match.responsibilities?.map(({ item, verdict, evidence, advice }) => ({
    text: item, verdict: responsibilityLabels[verdict], evidence, advice,
  }))
  const preferred = match.preferred?.map<SectionItem>(({ item, verdict, evidence }) => ({
    text: item, verdict: preferredLabels[verdict], evidence,
  }))
  const asItems = (items: string[] = []): SectionItem[] => items.map((text) => ({ text }))
  return {
    lists: [
      { label: '주요업무', items: responsibilities ?? asItems(sections?.responsibilities) },
      { label: '자격요건(필수)', items: asItems(sections?.requirements) },
      { label: '우대사항', items: preferred ?? asItems(sections?.preferred) },
      { label: '기술 스택', items: asItems(sections?.techStack) },
    ].filter(({ items }) => items.length > 0),
    conditions: basics ? [
      { label: '고용형태', value: basics.employmentType },
      { label: '경력 조건', value: basics.experience?.text },
      { label: '근무지', value: basics.location },
      { label: '마감일', value: basics.deadline },
    ].map(({ label, value }) => ({ label, value: value ?? '공고에 없음' })) : [],
  }
}

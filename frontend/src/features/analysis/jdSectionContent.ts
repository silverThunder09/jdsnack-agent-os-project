import type { MatchPreferred, MatchPreviewResult, MatchRequirement, MatchResponsibility } from '../../types/diagnosis'

const responsibilityLabels: Record<MatchResponsibility['verdict'], string> = {
  DONE: '해 봤음', SIMILAR: '비슷함', NO_EVIDENCE: '근거 없음',
}
const preferredLabels: Record<MatchPreferred['verdict'], string> = {
  MET: '있음', PARTIAL: '일부', NOT_MET: '없음',
}
const requirementLabels: Record<MatchRequirement['status'], string> = {
  MET: '충족', NOT_MET: '미충족', UNKNOWN: '판단 불가',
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
  const requirements = match.requirements?.map<SectionItem>(({ item, status, evidence }) => ({
    text: item, verdict: requirementLabels[status], evidence,
  }))
  const techStack = match.techStack
  const asItems = (items: string[] = []): SectionItem[] => items.map((text) => ({ text }))
  return {
    experienceText: match.experience?.warning
      ?? (match.experience?.status === 'UNKNOWN' ? '경력 조건 판단 불가' : null),
    lists: [
      { label: '주요업무', items: responsibilities ?? asItems(sections?.responsibilities) },
      { label: '자격요건(필수)', items: requirements ?? asItems(sections?.requirements) },
      { label: '우대사항', items: preferred ?? asItems(sections?.preferred) },
      { label: '기술 스택', items: techStack ? [] : asItems(sections?.techStack) },
    ].filter(({ items }) => items.length > 0),
    techGroups: techStack ? [
      { label: '일치', items: techStack.matched },
      { label: '비슷함', items: techStack.similar.map(({ jd, resume }) => `${jd} ↔ ${resume}`) },
      { label: '없음', items: techStack.missing },
    ].filter(({ items }) => items.length > 0) : [],
    conditions: basics ? [
      { label: '고용형태', value: basics.employmentType },
      { label: '경력 조건', value: basics.experience?.text },
      { label: '근무지', value: basics.location },
      { label: '마감일', value: basics.deadline },
    ].map(({ label, value }) => ({ label, value: value ?? '공고에 없음' })) : [],
  }
}

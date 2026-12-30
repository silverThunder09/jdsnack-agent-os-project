import type { MatchPreferred, MatchPreviewResult, MatchRequirement, MatchResponsibility } from '../../types/diagnosis'

export type VerdictTone = 'ok' | 'mid' | 'no' | 'gray'
export type Verdict = readonly [label: string, tone: VerdictTone]

/** 화면, Markdown, 인쇄가 같은 말을 쓰도록 판정 이름을 한 곳에 둔다. */
export const responsibilityVerdicts: Record<MatchResponsibility['verdict'], Verdict> = {
  DONE: ['해 봤음', 'ok'], SIMILAR: ['보완 필요', 'mid'], NO_EVIDENCE: ['근거 없음', 'no'],
}
export const preferredVerdicts: Record<MatchPreferred['verdict'], Verdict> = {
  MET: ['해 봤음', 'ok'], PARTIAL: ['보완 필요', 'mid'], NOT_MET: ['근거 없음', 'no'],
}
export const requirementVerdicts: Record<MatchRequirement['status'], Verdict> = {
  MET: ['충족', 'ok'], NOT_MET: ['미충족', 'no'], UNKNOWN: ['확인 필요', 'gray'],
}

type SectionItem = { text: string; verdict?: string; evidence?: string[]; advice?: string }

export function jdSectionContent(match: MatchPreviewResult) {
  const sections = match.jdSections
  const basics = sections?.basics
  const responsibilities = match.responsibilities?.map(({ item, verdict, evidence, advice }) => ({
    text: item, verdict: responsibilityVerdicts[verdict][0], evidence, advice,
  }))
  const preferred = match.preferred?.map<SectionItem>(({ item, verdict, evidence }) => ({
    text: item, verdict: preferredVerdicts[verdict][0], evidence,
  }))
  const requirements = match.requirements?.map<SectionItem>(({ item, status, evidence }) => ({
    text: item, verdict: requirementVerdicts[status][0], evidence,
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

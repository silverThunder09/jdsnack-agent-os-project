import type { AiCallFeature } from '../../types/adminAiUsage'

export const FEATURE_LABELS: Record<AiCallFeature, string> = {
  DIAGNOSIS: '이력서 진단',
  MATCH: 'JD 매칭',
  SENTENCE: '문장 첨삭',
  INTERVIEW: '면접 질문',
  JD_OCR: 'JD 이미지 OCR',
  COVER_LETTER: '자기소개서 초안',
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4 })
const krw = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 })
const count = new Intl.NumberFormat('ko-KR')

export function formatUsd(value: number | null | undefined): string {
  return value === null || value === undefined ? '미계산' : usd.format(value)
}

export function formatKrw(usdValue: number | null | undefined, krwPerUsd: number | null | undefined): string | null {
  if (usdValue === null || usdValue === undefined || !krwPerUsd) return null
  return `약 ${krw.format(usdValue * krwPerUsd)}원`
}

export function formatCount(value: number | null | undefined): string {
  return value === null || value === undefined ? '-' : count.format(value)
}

export function formatPercent(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`
}

export function formatMs(value: number): string {
  return value >= 1000 ? `${(value / 1000).toFixed(1)}초` : `${value}ms`
}

/** 서버가 준 +09:00 시각을 "12/03 14:05" 형태로 보여준다. */
export function formatCallTime(iso: string): string {
  const match = /^\d{4}-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso)
  return match ? `${match[1]}/${match[2]} ${match[3]}:${match[4]}` : iso
}

export function featureLabel(feature: string): string {
  return FEATURE_LABELS[feature as AiCallFeature] ?? feature
}

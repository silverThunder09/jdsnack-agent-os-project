import type { ReactNode } from 'react'
import { legalInfo, type LegalInfo } from './legalInfo'

const fieldNames: Record<keyof LegalInfo, string> = {
  operatorName: '운영자 이름',
  contactEmail: '연락 이메일',
  effectiveDate: '시행일',
  serverCountry: '서버 지역의 국가',
  databaseCountry: '데이터베이스 지역의 국가',
}

/** 운영 정보 한 칸. 아직 확인하지 않은 값은 지어내지 않고 무엇이 비었는지 보여 준다. */
export function LegalValue({ field }: { field: keyof LegalInfo }) {
  const value = legalInfo[field]
  if (!value) return <mark>[확인 필요: {fieldNames[field]}]</mark>
  return field === 'contactEmail' ? <a href={`mailto:${value}`}>{value}</a> : value
}

export function Article({ title, children }: { title: string; children: ReactNode }) {
  return <section><h2>{title}</h2>{children}</section>
}

/** 표 대신 쓰는 이름과 값 목록. 폰에서도 옆으로 밀지 않고 읽는다. */
export function Facts({ rows }: { rows: [name: string, value: ReactNode][] }) {
  return (
    <dl className="facts legal-page__facts">
      {rows.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
    </dl>
  )
}

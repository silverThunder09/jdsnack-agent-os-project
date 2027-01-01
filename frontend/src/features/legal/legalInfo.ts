/**
 * 약관과 처리방침에 들어가는 운영 정보. 이 파일의 값은 누구나 볼 수 있는 화면에 그대로 나온다.
 * 개발자가 확인하지 않은 값은 지어내지 않고 null로 두며, 화면에는 `확인 필요`로 표시한다.
 * null이 남아 있으면 운영에 올리지 않는다.
 */
export interface LegalInfo {
  /** 문서에 적는 운영자 이름. 개인정보 문의를 처리하는 곳의 이름으로도 쓴다. */
  operatorName: string | null
  /** 개인정보 요청과 탈퇴 요청을 받는 이메일 */
  contactEmail: string | null
  /** 두 문서의 시행일. 예: 2027년 1월 10일 */
  effectiveDate: string | null
  /** Railway 서비스가 배포된 지역의 국가 */
  serverCountry: string | null
  /** Neon 프로젝트가 있는 지역의 국가 */
  databaseCountry: string | null
}

export const legalInfo: LegalInfo = {
  operatorName: 'JDSnack 운영팀',
  contactEmail: 'jeg9017@gmail.com',
  effectiveDate: null,
  serverCountry: '미국',
  databaseCountry: '미국',
}

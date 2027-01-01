export type LegalPath = '/terms' | '/privacy'

export const legalDocuments: Record<LegalPath, string> = {
  '/terms': '이용약관',
  '/privacy': '개인정보 처리방침',
}

export function legalPathOf(pathname: string): LegalPath | undefined {
  const path = pathname.replace(/\/$/, '')
  return path === '/terms' || path === '/privacy' ? path : undefined
}

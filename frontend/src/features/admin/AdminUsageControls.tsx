import type { AdminRequest } from '../../hooks/useAdminAiUsage'
import { AdminApiError } from '../../services/adminAiUsage'

export function AdminRequestStatus({ request, loading, fallback }: {
  request: AdminRequest<unknown>
  loading: string
  fallback: string
}) {
  if (request.status === 'error') {
    const message = request.error instanceof AdminApiError && request.error.code === 'NOT_FOUND'
      ? '등록된 사용자 코드를 찾을 수 없어요.'
      : request.error instanceof Error ? request.error.message : fallback
    return <p className="admin-page__status admin-page__status--error" role="alert">{message}</p>
  }
  return request.status === 'loading'
    ? <p className="admin-page__status" role="status">{loading}</p>
    : null
}

export function AdminPager({ label, page, size, totalCount, onChange }: {
  label: string
  page: number
  size: number
  totalCount: number
  onChange: (page: number) => void
}) {
  const totalPages = Math.max(1, Math.ceil(totalCount / size))
  if (totalPages === 1 && page === 0) return null
  return (
    <nav className="admin-pager" aria-label={label}>
      <button type="button" className="ghost-button" disabled={page === 0} onClick={() => onChange(page - 1)}>이전</button>
      <span>{page + 1} / {totalPages}</span>
      <button type="button" className="ghost-button" disabled={page + 1 >= totalPages} onClick={() => onChange(page + 1)}>다음</button>
    </nav>
  )
}

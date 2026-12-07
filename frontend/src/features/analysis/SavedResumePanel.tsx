import { useState } from 'react'
import type { SavedResumeSummary } from '../../types/diagnosis'

const SAVED_RESUME_LIMIT = 5
const NAME_MAX_LENGTH = 100

interface SaveResumeFormProps {
  isSaving: boolean
  error: string
  notice: string
  onSave: (name: string) => Promise<boolean>
}

/** 현재 입력한 텍스트·파일을 이름을 붙여 계정에 저장한다. 파일은 서버가 추출한 텍스트만 보관한다. */
export function SaveResumeForm({ isSaving, error, notice, onSave }: SaveResumeFormProps) {
  const [name, setName] = useState('')
  const trimmed = name.trim()

  const handleSave = async () => {
    if (!trimmed || isSaving) return
    if (await onSave(trimmed)) setName('')
  }

  return (
    <div className="saved-resume-save" role="group" aria-label="이력서 저장">
      <label className="field-label" htmlFor="saved-resume-name">저장할 이력서 이름</label>
      <div className="saved-resume-save__controls">
        <input
          id="saved-resume-name"
          className="text-input"
          type="text"
          maxLength={NAME_MAX_LENGTH}
          placeholder="예: 백엔드 3년차 이력서"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <button type="button" className="ghost-button" onClick={handleSave} disabled={!trimmed || isSaving}>
          {isSaving ? '저장 중...' : '이력서 저장'}
        </button>
      </div>
      <p className="field-help">저장하면 이력서 텍스트가 계정에 보관되어 다른 공고 분석에 다시 쓸 수 있습니다. 원본 파일은 보관하지 않으며, 최대 {SAVED_RESUME_LIMIT}개까지 저장할 수 있습니다.</p>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      {notice ? <p className="field-help field-help--fetched" role="status">{notice}</p> : null}
    </div>
  )
}

interface SavedResumeListProps {
  resumes: SavedResumeSummary[]
  selectedId: string | null
  isLoading: boolean
  error: string
  onUse: (resume: SavedResumeSummary) => void
  onRename: (id: string, name: string) => Promise<boolean>
  onDelete: (resume: SavedResumeSummary) => Promise<void>
}

export function SavedResumeList({ resumes, selectedId, isLoading, error, onUse, onRename, onDelete }: SavedResumeListProps) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')

  const startEdit = (resume: SavedResumeSummary) => {
    setEditingId(resume.id)
    setDraftName(resume.name)
  }

  const submitRename = async (id: string) => {
    const trimmed = draftName.trim()
    if (!trimmed) return
    if (await onRename(id, trimmed)) setEditingId(null)
  }

  return (
    <section className="saved-resume-list" aria-label="저장된 이력서 목록">
      <p className="field-help">저장된 이력서 {resumes.length} / {SAVED_RESUME_LIMIT}개 · ‘사용’을 누르면 바로 다음 단계로 이동합니다.</p>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      {isLoading ? <p className="field-help" role="status">저장된 이력서를 불러오는 중...</p> : null}
      {!isLoading && resumes.length === 0 ? (
        <p className="field-help">저장된 이력서가 없습니다. 텍스트 입력 또는 파일 업로드 탭에서 이력서를 저장해 보세요.</p>
      ) : null}
      <ul className="saved-resume-list__items">
        {resumes.map((resume) => (
          <li key={resume.id} className={`saved-resume-item${resume.id === selectedId ? ' saved-resume-item--selected' : ''}`}>
            {editingId === resume.id ? (
              <>
                <label className="sr-only" htmlFor={`saved-resume-rename-${resume.id}`}>새 이력서 이름</label>
                <input
                  id={`saved-resume-rename-${resume.id}`}
                  className="text-input"
                  type="text"
                  maxLength={NAME_MAX_LENGTH}
                  value={draftName}
                  onChange={(event) => setDraftName(event.target.value)}
                />
                <div className="saved-resume-item__actions">
                  <button type="button" className="text-button" onClick={() => void submitRename(resume.id)} disabled={!draftName.trim()}>이름 저장</button>
                  <button type="button" className="text-button" onClick={() => setEditingId(null)}>취소</button>
                </div>
              </>
            ) : (
              <>
                <span className="saved-resume-item__name">
                  {resume.name}
                  {resume.id === selectedId ? <span className="option-tag option-tag--rec">선택됨</span> : null}
                </span>
                <div className="saved-resume-item__actions">
                  <button type="button" className="ghost-button" aria-label={`${resume.name} 사용`} onClick={() => onUse(resume)}>사용</button>
                  <button type="button" className="text-button" aria-label={`${resume.name} 이름 변경`} onClick={() => startEdit(resume)}>이름 변경</button>
                  <button type="button" className="text-button" aria-label={`${resume.name} 삭제`} onClick={() => void onDelete(resume)}>삭제</button>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

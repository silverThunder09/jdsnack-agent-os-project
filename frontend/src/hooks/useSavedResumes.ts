import { useState } from 'react'
import { deleteSavedResume, listSavedResumes, renameSavedResume, saveResume } from '../services/savedResumes'
import type { SavedResumeSummary } from '../types/diagnosis'

function errorMessage(reason: unknown): string {
  return reason instanceof Error && reason.message ? reason.message : '저장된 이력서 요청을 처리하지 못했습니다.'
}

export function useSavedResumes() {
  const [resumes, setResumes] = useState<SavedResumeSummary[]>([])
  const [hasLoaded, setHasLoaded] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [saveNotice, setSaveNotice] = useState('')

  const load = async () => {
    setIsLoading(true)
    setError('')
    try {
      setResumes(await listSavedResumes())
      setHasLoaded(true)
    } catch (reason) {
      setError(errorMessage(reason))
    } finally {
      setIsLoading(false)
    }
  }

  const save = async (name: string, source: { resumeText: string } | { file: File }): Promise<SavedResumeSummary | null> => {
    setIsSaving(true)
    setSaveError('')
    setSaveNotice('')
    try {
      const saved = await saveResume(name, source)
      setResumes((current) => [saved, ...current.filter((resume) => resume.id !== saved.id)])
      setSaveNotice(`‘${saved.name}’ 이력서를 저장했습니다. 다음 분석부터 ‘저장된 이력서’ 탭에서 고를 수 있습니다.`)
      return saved
    } catch (reason) {
      setSaveError(errorMessage(reason))
      return null
    } finally {
      setIsSaving(false)
    }
  }

  const rename = async (id: string, name: string): Promise<SavedResumeSummary | null> => {
    setError('')
    try {
      const renamed = await renameSavedResume(id, name)
      setResumes((current) => current.map((resume) => (resume.id === id ? renamed : resume)))
      return renamed
    } catch (reason) {
      setError(errorMessage(reason))
      return null
    }
  }

  const remove = async (id: string): Promise<boolean> => {
    setError('')
    try {
      await deleteSavedResume(id)
      setResumes((current) => current.filter((resume) => resume.id !== id))
      return true
    } catch (reason) {
      setError(errorMessage(reason))
      return false
    }
  }

  const clearSaveFeedback = () => {
    setSaveError('')
    setSaveNotice('')
  }

  return { resumes, hasLoaded, isLoading, isSaving, error, saveError, saveNotice, load, save, rename, remove, clearSaveFeedback }
}

export type SavedResumesState = ReturnType<typeof useSavedResumes>

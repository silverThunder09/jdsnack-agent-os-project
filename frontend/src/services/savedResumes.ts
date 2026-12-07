import type { ApiResponse, SavedResumeSummary } from '../types/diagnosis'
import { ApiContractError, NetworkError } from './api'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? ''
const BASE_PATH = `${API_BASE_URL}/api/saved-resumes`
const DEFAULT_ERROR_MESSAGE = '저장된 이력서 요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.'

async function send(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(path, { credentials: 'include', ...init })
  } catch {
    throw new NetworkError()
  }
}

async function readData<T>(response: Response): Promise<T> {
  let payload: ApiResponse<T> | null
  try {
    payload = (await response.json()) as ApiResponse<T>
  } catch {
    payload = null
  }
  if (response.ok && payload?.success && payload.data !== null && payload.data !== undefined) return payload.data
  throw payload?.error ? new ApiContractError(payload.error) : new Error(DEFAULT_ERROR_MESSAGE)
}

export async function listSavedResumes(): Promise<SavedResumeSummary[]> {
  return readData(await send(BASE_PATH, { headers: { Accept: 'application/json' } }))
}

/** 텍스트 또는 PDF·DOCX 파일을 이름과 함께 저장한다. 파일은 서버에서 텍스트만 추출해 보관한다. */
export async function saveResume(name: string, source: { resumeText: string } | { file: File }): Promise<SavedResumeSummary> {
  if ('file' in source) {
    const form = new FormData()
    form.append('name', name)
    form.append('resumeFile', source.file)
    return readData(await send(BASE_PATH, { method: 'POST', body: form }))
  }
  return readData(await send(BASE_PATH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ name, resumeText: source.resumeText }),
  }))
}

export async function renameSavedResume(id: string, name: string): Promise<SavedResumeSummary> {
  return readData(await send(`${BASE_PATH}/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ name }),
  }))
}

export async function deleteSavedResume(id: string): Promise<void> {
  const response = await send(`${BASE_PATH}/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Accept: 'application/json' },
  })
  if (response.ok) return
  await readData<never>(response)
}

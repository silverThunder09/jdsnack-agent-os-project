import type { SentenceEdit } from '../../types/diagnosis'

export const SENTENCE_WORKSPACE_PATH = '/analysis/sentence'
const READY = 'jdsnack:sentence-ready'
const RESULT = 'jdsnack:sentence-result'
const TIMEOUT_MS = 5_000

export interface SentenceWorkspaceData {
  resumeText: string
  resumeName: string
  jobTitle: string
  edits: SentenceEdit[]
}

export function openSentenceWorkspace(data: SentenceWorkspaceData): (() => void) | null {
  const popup = window.open(SENTENCE_WORKSPACE_PATH, '_blank', 'popup,width=1200,height=800')
  if (!popup) return null

  const origin = window.location.origin
  const timer = window.setTimeout(stop, TIMEOUT_MS)
  function stop() {
    window.clearTimeout(timer)
    window.removeEventListener('message', send)
  }
  const send = (event: MessageEvent) => {
    if (event.source !== popup || event.origin !== origin || event.data !== READY) return
    try {
      if (popup.location.pathname !== SENTENCE_WORKSPACE_PATH) return
      popup.postMessage({ type: RESULT, data }, origin)
      stop()
    } catch {
      // The popup can navigate away between announcing readiness and receiving the result.
      stop()
    }
  }
  window.addEventListener('message', send)
  return stop
}

export function receiveSentenceWorkspace(onResult: (data: SentenceWorkspaceData | null) => void): () => void {
  const opener: Window | null = window.opener
  const origin = window.location.origin
  const timer = window.setTimeout(() => {
    stop()
    onResult(null)
  }, TIMEOUT_MS)

  function stop() {
    window.clearTimeout(timer)
    window.removeEventListener('message', receive)
  }
  function receive(event: MessageEvent) {
    if (!opener || event.source !== opener || event.origin !== origin || event.data?.type !== RESULT) return
    stop()
    window.opener = null
    onResult(event.data.data)
  }

  window.addEventListener('message', receive)
  opener?.postMessage(READY, origin)
  return stop
}

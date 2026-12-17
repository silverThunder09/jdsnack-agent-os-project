import type { SentenceEdit } from '../../types/diagnosis'

export const SENTENCE_WORKSPACE_PATH = '/analysis/sentence'
const READY = 'jdsnack:sentence-ready'
const RESULT = 'jdsnack:sentence-result'
const HANDSHAKE_TIMEOUT_MS = 5_000
/** 문장 첨삭은 새 창이 열린 뒤 AI 응답을 기다린다. 서버 요청 제한 시간(30초)보다 넉넉하게 둔다. */
const RESULT_TIMEOUT_MS = 120_000

export interface SentenceWorkspaceData {
  resumeText: string
  resumeName: string
  jobTitle: string
  edits: SentenceEdit[]
}

export interface SentenceResultMessage {
  type: string
  data: SentenceWorkspaceData | null
  error?: string
}

/**
 * '문장 첨삭' 창을 먼저 열고, 준비 신호를 받은 뒤에만 {@code load}로 결과를 가져와 넘긴다.
 * AI 호출을 클릭 전에 끝내면 팝업 차단에 걸리므로 창을 먼저 열고 결과는 나중에 보낸다.
 */
export function openSentenceWorkspace(
  labels: Pick<SentenceWorkspaceData, 'jobTitle' | 'resumeName'>,
  resumeText: string,
  load: () => Promise<SentenceEdit[]>,
): (() => void) | null {
  const popup = window.open(SENTENCE_WORKSPACE_PATH, '_blank', 'popup,width=1200,height=800')
  if (!popup) return null
  const target: Window = popup

  const origin = window.location.origin
  const timer = window.setTimeout(stop, HANDSHAKE_TIMEOUT_MS)
  let loading = false
  function stop() {
    window.clearTimeout(timer)
    window.removeEventListener('message', send)
  }
  function post(message: SentenceResultMessage) {
    try {
      if (target.location.pathname !== SENTENCE_WORKSPACE_PATH) return
      target.postMessage(message, origin)
    } catch {
      // The popup can navigate away between announcing readiness and receiving the result.
    } finally {
      stop()
    }
  }
  const send = (event: MessageEvent) => {
    if (loading || event.source !== target || event.origin !== origin || event.data !== READY) return
    loading = true
    window.clearTimeout(timer)
    load().then(
      (edits) => post({ type: RESULT, data: { ...labels, resumeText, edits } }),
      (error: unknown) => post({
        type: RESULT,
        data: null,
        error: error instanceof Error && error.message ? error.message : '문장 첨삭을 불러오지 못했습니다.',
      }),
    )
  }
  window.addEventListener('message', send)
  return stop
}

export function receiveSentenceWorkspace(
  onResult: (data: SentenceWorkspaceData | null, error?: string) => void,
): () => void {
  const opener: Window | null = window.opener
  const origin = window.location.origin
  const timer = window.setTimeout(() => {
    stop()
    onResult(null)
  }, RESULT_TIMEOUT_MS)

  function stop() {
    window.clearTimeout(timer)
    window.removeEventListener('message', receive)
  }
  function receive(event: MessageEvent) {
    if (!opener || event.source !== opener || event.origin !== origin || event.data?.type !== RESULT) return
    const message = event.data as SentenceResultMessage
    stop()
    window.opener = null
    onResult(message.data ?? null, message.error)
  }

  window.addEventListener('message', receive)
  opener?.postMessage(READY, origin)
  return stop
}

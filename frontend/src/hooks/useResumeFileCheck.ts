import { useEffect, useRef, useState } from 'react'
import { ApiContractError, checkResumeFile, NetworkError } from '../services/api'
import { inferResumeMode } from '../features/analysis/analysisUtils'

const LOW_TEXT_MESSAGE = '파일에서 텍스트를 충분히 읽지 못했습니다. 텍스트가 포함된 파일로 바꾸거나 이력서 내용을 직접 붙여넣어 주세요.'
const RECOVERY_MESSAGE = '파일을 다시 선택하거나 이력서 내용을 직접 붙여넣어 주세요.'

type FileCheckState =
  | { status: 'idle'; message: null }
  | { status: 'ready'; message: null; textLength?: number; pageCount?: number }
  | { status: 'checking' | 'error'; message: string }

function checkErrorMessage(error: unknown) {
  if (error instanceof NetworkError) return `네트워크 연결을 확인해 주세요. ${RECOVERY_MESSAGE}`
  if (error instanceof ApiContractError) return `${error.message} ${RECOVERY_MESSAGE}`
  return `파일을 확인하지 못했습니다. ${RECOVERY_MESSAGE}`
}

export function useResumeFileCheck() {
  const [state, setState] = useState<FileCheckState>({ status: 'idle', message: null })
  const activeCheck = useRef<AbortController | null>(null)

  useEffect(() => () => activeCheck.current?.abort(), [])

  function checkFile(file: File | null) {
    activeCheck.current?.abort()
    activeCheck.current = null
    if (!file || !inferResumeMode(file)) {
      setState({ status: 'idle', message: null })
      return
    }

    const controller = new AbortController()
    activeCheck.current = controller
    setState({ status: 'checking', message: '파일에서 읽을 수 있는 텍스트를 확인하고 있습니다.' })
    void checkResumeFile(file, controller.signal).then((result) => {
      if (controller.signal.aborted) return
      setState(result.status === 'READY'
        ? { status: 'ready', message: null, textLength: result.textLength, pageCount: result.pageCount }
        : { status: 'error', message: LOW_TEXT_MESSAGE })
    }, (error: unknown) => {
      if (controller.signal.aborted) return
      setState({ status: 'error', message: checkErrorMessage(error) })
    })
  }

  return { fileCheck: state, checkFile }
}

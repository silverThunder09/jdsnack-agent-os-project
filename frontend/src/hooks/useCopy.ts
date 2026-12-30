import { useState } from 'react'

/** 글을 클립보드에 복사하고 결과를 한 줄로 알려 준다. */
export function useCopy() {
  const [notice, setNotice] = useState('')

  async function copy(text: string, message: string) {
    try {
      await navigator.clipboard.writeText(text)
      setNotice(message)
    } catch {
      setNotice('복사하지 못했어요. 브라우저의 클립보드 권한을 확인해 주세요.')
    }
  }

  return { copy, notice }
}

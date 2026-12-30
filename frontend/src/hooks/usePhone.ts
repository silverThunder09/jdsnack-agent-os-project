import { useSyncExternalStore } from 'react'

const PHONE_WIDTH = '(width < 640px)'

function readPhoneWidth(): boolean {
  return window.matchMedia?.(PHONE_WIDTH).matches ?? false
}

function subscribeToPhoneWidth(listener: () => void): () => void {
  const query = window.matchMedia?.(PHONE_WIDTH)
  query?.addEventListener('change', listener)
  return () => query?.removeEventListener('change', listener)
}

/** 폰 너비(640px 미만)인지 알려 준다. 폰과 웹의 구성이 달라 CSS만으로 바꿀 수 없는 곳에서만 쓴다. */
export function usePhone(): boolean {
  return useSyncExternalStore(subscribeToPhoneWidth, readPhoneWidth)
}

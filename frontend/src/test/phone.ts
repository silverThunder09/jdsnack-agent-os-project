import { vi } from 'vitest'

/** 폰 너비로 그리게 한다. 되돌릴 때는 `vi.unstubAllGlobals()`를 쓴다. */
export function stubPhoneWidth(phone = true): void {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: phone, addEventListener: vi.fn(), removeEventListener: vi.fn() })))
}

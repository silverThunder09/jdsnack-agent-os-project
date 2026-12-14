// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'

describe('AC-03 / TC-03 Playwright server port', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it('uses port 4173 and permits local server reuse without an override', async () => {
    vi.stubEnv('CI', undefined)
    vi.stubEnv('PLAYWRIGHT_PORT', undefined)

    const { default: config } = await import('./playwright.config')

    expect(config.use?.baseURL).toBe('http://127.0.0.1:4173')
    expect(config.webServer).toMatchObject({
      command: 'npm run dev -- --host 127.0.0.1 --port 4173',
      url: config.use?.baseURL,
      reuseExistingServer: true,
    })
  })

  it('uses the explicit port everywhere and requires its own server', async () => {
    vi.stubEnv('CI', undefined)
    vi.stubEnv('PLAYWRIGHT_PORT', '4188')

    const { default: config } = await import('./playwright.config')

    expect(config.use?.baseURL).toBe('http://127.0.0.1:4188')
    expect(config.webServer).toMatchObject({
      command: 'npm run dev -- --host 127.0.0.1 --port 4188 --strictPort',
      url: config.use?.baseURL,
      reuseExistingServer: false,
    })
  })

  it('rejects a port outside the valid range', async () => {
    vi.stubEnv('PLAYWRIGHT_PORT', '65536')

    await expect(import('./playwright.config')).rejects.toThrow('PLAYWRIGHT_PORT must be a port number')
  })
})

import { defineConfig, devices } from '@playwright/test'

const configuredPort = process.env.PLAYWRIGHT_PORT
const port = configuredPort ?? '4173'
if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65_535) {
  throw new Error('PLAYWRIGHT_PORT must be a port number from 1 to 65535')
}
const baseURL = `http://127.0.0.1:${port}`

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  webServer: {
    command: `npm run dev -- --host 127.0.0.1 --port ${port}${configuredPort === undefined ? '' : ' --strictPort'}`,
    cwd: '.',
    url: baseURL,
    reuseExistingServer: configuredPort === undefined && !process.env.CI,
    timeout: 120_000,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
})

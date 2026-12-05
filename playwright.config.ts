import { defineConfig, devices } from '@playwright/test';

// E2E against a local production server by default, or a deployed URL via E2E_BASE_URL.
// Locally: without COINGECKO_API_KEY the pages must render the evidence and an explicit price-data notice.
// E2E_PORT: a server already running locally (e.g. a tunnel to a server that has the CoinGecko key)
const base = process.env.E2E_BASE_URL ?? (process.env.E2E_PORT ? `http://127.0.0.1:${process.env.E2E_PORT}` : undefined);
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  retries: 0,
  reporter: [['list']],
  use: { baseURL: base ?? 'http://127.0.0.1:3100', trace: 'retain-on-failure', launchOptions: process.env.E2E_CHROMIUM_PATH ? { executablePath: process.env.E2E_CHROMIUM_PATH, args: ['--no-sandbox', '--disable-dev-shm-usage'] } : {} },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
    { name: 'desktop-dark', use: { ...devices['Desktop Chrome'], colorScheme: 'dark' } },
  ],
  webServer: base ? undefined : { command: 'pnpm start -p 3100', url: 'http://127.0.0.1:3100', reuseExistingServer: true, timeout: 60_000 },
});

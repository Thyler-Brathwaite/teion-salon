import { defineConfig, devices } from '@playwright/test'

const URL = 'http://localhost:4173'

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  // Layout, axe and screenshot checks measure the finished page; e2e/motion.spec.js opts into motion (Ruling O).
  use: { baseURL: URL, trace: 'retain-on-failure', reducedMotion: 'reduce' },
  projects: [
    { name: 'phone-chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    { name: 'phone-webkit', use: { ...devices['iPhone 13'] } },
    { name: 'tablet-chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 768, height: 1024 }, hasTouch: true } },
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    command: 'npx vite preview --outDir dist-e2e --port 4173 --strictPort',
    url: URL,
    reuseExistingServer: !process.env.CI,
  },
})

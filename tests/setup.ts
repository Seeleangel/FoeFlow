import '@testing-library/jest-dom'
import { vi } from 'vitest'

vi.stubGlobal('ResizeObserver', class {
  observe() {}
  unobserve() {}
  disconnect() {}
})

vi.mock('@/lib/webWorkspace', () => ({
  currentWebWorkspace: () => 'browser-test-workspace',
}))

vi.mock('@/lib/browserDb', async () => await import('./mocks/browser-db'))

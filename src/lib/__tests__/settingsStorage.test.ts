import { describe, it, expect, beforeEach, vi } from 'vitest'
import { loadSettings, saveAgentRuntimeMode, saveSettings } from '../settingsStorage'
import { getAgentRuntimeMode, setAgentRuntimeMode } from '../agentRuntimeMode'
import { getDb } from '@/hooks/useDb'

describe('settingsStorage', () => {
  beforeEach(async () => {
    const db = await getDb()
    await db.execute("DELETE FROM settings")
    setAgentRuntimeMode('loop')
  })

  it('should return hasSeenWelcome as false when not set', async () => {
    const settings = await loadSettings()
    expect(settings.hasSeenWelcome).toBe(false)
  })

  it('should save and load hasSeenWelcome=true', async () => {
    await saveSettings({
      apiUrl: 'https://test.com',
      apiKey: 'sk-test',
      modelName: 'test-model',
      brandColor: '#8B1A1A',
      enabledAuditRules: [],
      hasSeenWelcome: true,
    })
    const settings = await loadSettings()
    expect(settings.hasSeenWelcome).toBe(true)
  })

  it('should save and load hasSeenWelcome=false', async () => {
    await saveSettings({
      apiUrl: 'https://test.com',
      apiKey: 'sk-test',
      modelName: 'test-model',
      brandColor: '#8B1A1A',
      enabledAuditRules: [],
      hasSeenWelcome: false,
    })
    const settings = await loadSettings()
    expect(settings.hasSeenWelcome).toBe(false)
  })

  it('defaults to loop and persists an immediately active legacy override', async () => {
    expect((await loadSettings()).agentRuntime).toBe('loop')
    await saveAgentRuntimeMode('legacy')
    expect(getAgentRuntimeMode()).toBe('legacy')
    expect((await loadSettings()).agentRuntime).toBe('legacy')
    const db = await getDb()
    expect(await db.select("SELECT value FROM settings WHERE key = 'agentRuntime'")).toContainEqual({ key: 'agentRuntime', value: 'legacy' })
  })

  it('skips DB writes during loadSettings when no legacy secret key exists and scrubs legacy apiKey/imapAuthCode', async () => {
    const db = await getDb()
    await saveSettings({
      apiUrl: 'https://test.com',
      apiKey: 'sk-ignored',
      modelName: 'test-model',
      brandColor: '#8B1A1A',
      enabledAuditRules: [],
      hasSeenWelcome: true,
      imapEmail: 'user@ecnu.edu.cn',
      imapAuthCode: 'secret-imap-code',
    })
    const savedRows = await db.select<{ key: string }[]>("SELECT key FROM settings")
    expect(savedRows.some(r => r.key === 'apiKey' || r.key === 'imapAuthCode')).toBe(false)

    const executeSpy = vi.spyOn(db, 'execute')
    try {
      const cleanLoaded = await loadSettings()
      expect(cleanLoaded.imapAuthCode).toBe('')
      expect(executeSpy).not.toHaveBeenCalled()

      await db.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", ['imapAuthCode', 'legacy-auth'])
      await db.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", ['apiKey', 'legacy-key'])
      executeSpy.mockClear()

      const scrubbedLoaded = await loadSettings()
      expect(scrubbedLoaded.apiKey).toBe('')
      expect(scrubbedLoaded.imapAuthCode).toBe('')
      expect(executeSpy).toHaveBeenCalledTimes(1)
      expect(executeSpy).toHaveBeenCalledWith("DELETE FROM settings WHERE key IN ('apiKey', 'imapAuthCode')")
    } finally {
      executeSpy.mockRestore()
    }
  })
})

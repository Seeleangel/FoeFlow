import { describe, it, expect, beforeEach } from 'vitest'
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
})

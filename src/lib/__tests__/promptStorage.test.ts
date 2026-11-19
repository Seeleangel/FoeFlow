import { describe, it, expect } from 'vitest';
import { DEFAULT_PROMPTS } from '@/lib/promptStorage';

describe('DEFAULT_PROMPTS', () => {
  it('has auditPrompt', () => {
    expect(DEFAULT_PROMPTS.auditPrompt).toBeDefined();
    expect(typeof DEFAULT_PROMPTS.auditPrompt).toBe('string');
    expect(DEFAULT_PROMPTS.auditPrompt.length).toBeGreaterThan(100);
  });

  it('has imageGenerationPrompt', () => {
    expect(DEFAULT_PROMPTS.imageGenerationPrompt).toBeDefined();
    expect(typeof DEFAULT_PROMPTS.imageGenerationPrompt).toBe('string');
    expect(DEFAULT_PROMPTS.imageGenerationPrompt.length).toBeGreaterThan(50);
  });
});

describe('loadPromptTemplates', () => {
  it('loads defaults when DB is unavailable', async () => {
    const { loadPromptTemplates } = await import('@/lib/promptStorage');
    const templates = await loadPromptTemplates();
    expect(templates.auditPrompt).toBeDefined();
    expect(templates.imageGenerationPrompt).toBeDefined();
  });
});

describe('applyPromptTemplate', () => {
  it('replaces placeholders in template strings', async () => {
    const { applyPromptTemplate } = await import('@/lib/promptStorage');
    const result = applyPromptTemplate('Hello {name}, welcome to {place}!', {
      name: 'World',
      place: 'ECNU',
    });
    expect(result).toBe('Hello World, welcome to ECNU!');
  });
});

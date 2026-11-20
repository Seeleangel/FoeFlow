import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { main } from '../run';

describe('promptFile injection', () => {
  it('uses the supplied prompt without reading the database and records its hash', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'foeflow-prompt-file-'));
    try {
      const promptPath = join(folder, 'v2.txt');
      const promptText = 'CUSTOM_V2_PROMPT\n{text}\n{enabledRules}\n{year}';
      writeFileSync(promptPath, promptText);
      const goldenPath = join(folder, 'golden.json');
      writeFileSync(goldenPath, JSON.stringify([{ id: 'custom', title: 'custom', text: '正常活动正文。', expectedIssues: [] }]));
      const output = join(folder, 'report');
      await main(['--mock', '--golden', goldenPath, '--promptFile', promptPath, '--output', output]);
      const report = JSON.parse(readFileSync(output + '.json', 'utf8'));
      expect(report.prompt.id).toBe(promptPath);
      expect(report.prompt.sha256).toBe(createHash('sha256').update(promptText).digest('hex'));
      expect(report.runs).toHaveLength(1);
      expect(report.badCases).toEqual([]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('rejects an empty prompt file', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'foeflow-prompt-empty-'));
    try {
      const promptPath = join(folder, 'empty.txt');
      writeFileSync(promptPath, '  ');
      await expect(main(['--mock', '--promptFile', promptPath, '--output', join(folder, 'report')])).rejects.toThrow('invalid_prompt');
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getAllAuditRecords, saveAuditRecord, updateAuditFeedback } from '../../src/lib/auditStorage';

const db = vi.hoisted(() => ({ select: vi.fn(), execute: vi.fn() }));
vi.mock('@/hooks/useDb', () => ({ getDb: vi.fn(async () => db) }));

describe('auditStorage metadata', () => {
  beforeEach(() => vi.clearAllMocks());

  it('should read legacy records without ruleIds or usage metadata', async () => {
    db.select.mockResolvedValue([{
      id: 'legacy',
      input_type: 'text',
      input_content: '旧记录',
      result_json: '{"issues":[{"dimension":"text","severity":"low","message":"旧问题","suggestion":"修改"}]}',
      created_at: 1,
    }]);
    const records = await getAllAuditRecords();
    expect(records[0].resultJson.issues[0].ruleId).toBeUndefined();
    expect(records[0].usage).toBeNull();
    expect(records[0].latencyMs).toBeNull();
    expect(records[0].modelName).toBeNull();
    expect(records[0].feedback).toEqual({});
  });

  it('should migrate stored index-array feedback to stable issue keys', async () => {
    db.select.mockResolvedValue([{
      id: 'legacy-feedback', input_type: 'text', input_content: '旧记录',
      result_json: '{"issues":[{"dimension":"text","severity":"low","message":"旧问题","suggestion":"修改"}]}',
      feedback_json: '[{"status":"accepted"}]', created_at: 1,
    }]);
    const records = await getAllAuditRecords();
    expect(Object.keys(records[0].feedback)[0]).toMatch(/^issue-/);
    expect(Object.values(records[0].feedback)[0]).toEqual({ status: 'accepted' });
  });

  it('should save parse status, ruleIds, usage, latency, and model name', async () => {
    await saveAuditRecord({
      id: 'new',
      inputType: 'text',
      inputContent: '新记录',
      resultJson: {
        issues: [{ ruleId: 'typo', dimension: 'text', severity: 'high', message: '错别字', suggestion: '修改' }],
        parseStatus: 'ok',
      },
      usage: { promptTokens: 10, completionTokens: 2, totalTokens: 12 },
      latencyMs: 123,
      modelName: 'test-model',
      feedback: {},
      sessionId: 'session-1',
      inputHash: 'input-hash',
      promptHash: 'prompt-hash',
      createdAt: 2,
    });
    const [sql, values] = db.execute.mock.calls[0];
    expect(sql).toContain('usage_json');
    expect(JSON.parse(values[3])).toMatchObject({ parseStatus: 'ok', issues: [{ ruleId: 'typo' }] });
    expect(JSON.parse(values[4])).toEqual({ promptTokens: 10, completionTokens: 2, totalTokens: 12 });
    expect(values.slice(5)).toEqual([123, 'test-model', '{}', 'session-1', 'input-hash', 'prompt-hash', 2]);
  });

  it('should persist marked feedback and clear it on undo', async () => {
    await updateAuditFeedback('record-1', { 'issue-1': { status: 'rejected', reason: '误判' } });
    expect(db.execute.mock.calls[0][0]).toContain('UPDATE audit_records SET feedback_json');
    expect(db.execute.mock.calls[0][1]).toEqual(['{"issue-1":{"status":"rejected","reason":"误判"}}', 'record-1']);
    await updateAuditFeedback('record-1', {});
    expect(db.execute.mock.calls[1][1]).toEqual(['{}', 'record-1']);
  });
});

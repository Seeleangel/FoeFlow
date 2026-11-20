import { expect, it, vi } from 'vitest';
import type { Database } from 'sql.js';
import { captureMutation } from '../syncClient';

it('keeps account and credential fields out of captured sync payloads', () => {
  const row = { event_id: 'event-1', name: 'sync_completed', workspace_id: 'private-workspace', accountId: 'private-account', apiKey: 'secret', properties_json: '{}' };
  const run = vi.fn();
  const db = {
    run,
    prepare: vi.fn((query: string) => ({
      step: () => query.includes('FROM "analytics_events"'),
      getAsObject: () => row,
      free: () => {},
    })),
  } as unknown as Database;
  captureMutation(db, { table: 'analytics_events', ids: ['event-1'] });
  const payload = JSON.parse(String(vi.mocked(run).mock.calls[0][1]?.[4]));
  expect(payload).toEqual({ event_id: 'event-1', name: 'sync_completed', properties_json: '{}' });
});

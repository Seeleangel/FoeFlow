export type QueuedMessageMode = 'steer' | 'followUp';

export interface QueuedAgentMessage {
  id: string;
  mode: QueuedMessageMode;
  text: string;
  createdAt: number;
}

/**
 * Pi-style mid-run input queue:
 * - `steer` messages are drained right after the active tool turn to redirect the running loop.
 * - `followUp` messages run automatically after the current run finishes.
 */
export class AgentMessageQueue {
  private items: QueuedAgentMessage[] = [];
  private listeners = new Set<(items: QueuedAgentMessage[]) => void>();

  enqueue(mode: QueuedMessageMode, text: string): QueuedAgentMessage | null {
    const clean = text.trim();
    if (!clean) return null;
    const entry: QueuedAgentMessage = {
      id: 'q-' + crypto.randomUUID().slice(0, 12),
      mode,
      text: clean,
      createdAt: Date.now(),
    };
    this.items = [...this.items, entry];
    this.notify();
    return entry;
  }

  drainSteer(): string[] {
    const steered = this.items.filter(item => item.mode === 'steer');
    if (!steered.length) return [];
    this.items = this.items.filter(item => item.mode !== 'steer');
    this.notify();
    return steered.map(item => item.text);
  }

  shiftFollowUp(): string | undefined {
    const idx = this.items.findIndex(item => item.mode === 'followUp');
    if (idx < 0) return undefined;
    const next = this.items[idx];
    this.items = [...this.items.slice(0, idx), ...this.items.slice(idx + 1)];
    this.notify();
    return next.text;
  }

  remove(id: string): void {
    const filtered = this.items.filter(item => item.id !== id);
    if (filtered.length === this.items.length) return;
    this.items = filtered;
    this.notify();
  }

  clear(): void {
    if (!this.items.length) return;
    this.items = [];
    this.notify();
  }

  snapshot(): QueuedAgentMessage[] {
    return this.items.map(item => ({ ...item }));
  }

  subscribe(listener: (items: QueuedAgentMessage[]) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const copy = this.snapshot();
    for (const listener of this.listeners) {
      listener(copy);
    }
  }
}

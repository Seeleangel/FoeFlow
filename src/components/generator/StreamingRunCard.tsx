import { useEffect, useRef, useState } from 'react';
import AgentRunCard from './AgentRunCard';
import { streamChat, type StreamChatRequest, type StreamChatResult, type StreamToolCall } from '@/lib/streamChat';
import type { ModelCallRecord } from '@/lib/editorialTypesV3';

interface Props {
  request: Omit<StreamChatRequest, 'stream' | 'onEvent' | 'onModelCall'>;
  onModelCall?: (record: ModelCallRecord) => void;
}

/** Optional streaming path for the next controller phase; current Generator handlers are untouched. */
export default function StreamingRunCard({ request, onModelCall }: Props) {
  const [text, setText] = useState(''), [toolCalls, setToolCalls] = useState<StreamToolCall[]>([]);
  const [record, setRecord] = useState<ModelCallRecord>(), [interrupted, setInterrupted] = useState<StreamChatResult['interrupted']>();
  const [running, setRunning] = useState(false);
  const controller = useRef<AbortController | undefined>(undefined), attempt = useRef(0);
  const start = async () => {
    controller.current?.abort();
    const abort = new AbortController(); controller.current = abort;
    attempt.current++;
    setRunning(true); setInterrupted(undefined);
    const result = await streamChat({ ...request, stream: true, attempt: attempt.current, onEvent: events => {
      for (const event of events) {
        if (event.type === 'text') setText(current => current + event.text);
        else if (event.type === 'tool_calls') setToolCalls(event.toolCalls);
      }
    }, onModelCall: record => { setRecord(record); onModelCall?.(record); } }, abort.signal);
    setText(result.text); setToolCalls(result.toolCalls); setInterrupted(result.interrupted); setRunning(false);
  };
  useEffect(() => { void start(); return () => controller.current?.abort(); }, []);
  const report = record ? { runId: record.callId, startedAt: record.startedAt, endedAt: record.endedAt, outcome: record.interrupted ? 'stopped' as const : 'ready' as const, modelCalls: [record], agentDiagnostics: [] } : undefined;
  return <AgentRunCard report={report} events={[]} active={running} streamingText={text} streamToolCalls={toolCalls} streamInterrupted={interrupted} onStreamRetry={() => { setText(''); setToolCalls([]); void start(); }} onStreamStop={() => { controller.current?.abort(); setRunning(false); }} onStopAction={() => {}} />;
}

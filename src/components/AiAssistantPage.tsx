import { useState } from 'react';
import { Send, MessageSquare, Wrench } from 'lucide-react';
import type { AssistantToolTrace } from '../types/safety';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  referencedEventIds?: string[];
  toolCalls?: AssistantToolTrace[];
  timestamp: string;
}

interface AiAssistantPageProps {
  onJumpToEventId: (eventId: string) => void;
  onAssistantActionComplete: () => void;
}

const STARTER_PROMPTS = [
  'Inspect CAM-07 Manifold East right now and correlate with current sensor levels',
  'Run the autonomous watchdog and explain what it prioritized',
  'Investigate our highest-priority pending review and explain why it was flagged',
  'Show recent sensor alarms and check if any cameras need attention',
  'What events were detected today?',
  'Summarize today’s safety report separating AI predictions from verified incidents',
];

export function AiAssistantPage({
  onJumpToEventId,
  onAssistantActionComplete,
}: AiAssistantPageProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'assistant',
      content:
        'Autonomous Safety Assistant (Agent 12) is equipped with live SQLite query tools, sensor telemetry tools, and camera dispatch tools. Ask me to investigate events, inspect a specific facility camera, or run an autonomous watchdog cycle.',
      timestamp: new Date().toISOString(),
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  const sendQuery = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMessage = {
      role: 'user',
      content: trimmed,
      timestamp: new Date().toISOString(),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);

    try {
      const resp = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: trimmed,
          history: nextHistory.map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Assistant request failed.');

      const toolCalls: AssistantToolTrace[] = data.toolCalls ?? [];
      if (
        toolCalls.some(
          (t) =>
            t.name === 'inspect_facility_camera' ||
            t.name === 'run_autonomous_watchdog'
        )
      ) {
        onAssistantActionComplete();
      }

      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: data.answer,
          referencedEventIds: data.referencedEventIds ?? [],
          toolCalls,
          timestamp: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content:
            err instanceof Error
              ? `Error querying safety database: ${err.message}`
              : 'Error querying safety database.',
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Starter Queries Sidebar */}
      <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-4 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Tool-Using Autonomous Agent (Agent 12)
          </h3>
          <p className="text-xs text-slate-500 mt-1">
            Agent 12 autonomously plans and invokes backend tools—querying SQLite, checking live telemetry, or dispatching multi-agent camera inspections—before answering.
          </p>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-600">Agentic Prompts</p>
          <div className="space-y-1.5">
            {STARTER_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={loading}
                onClick={() => sendQuery(q)}
                className="w-full text-left px-3 py-2 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Chat Viewport */}
      <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg flex flex-col h-[640px]">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-blue-700" />
            <h3 className="text-sm font-semibold text-slate-900">
              Agent 12 · Autonomous Safety Assistant
            </h3>
          </div>
          <span className="text-xs font-mono text-slate-500">
            Function Calling · SQLite Grounded
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.map((msg, idx) => (
            <div
              key={idx}
              className={`flex flex-col ${
                msg.role === 'user' ? 'items-end' : 'items-start'
              }`}
            >
              {msg.toolCalls && msg.toolCalls.length > 0 && (
                <div className="max-w-[85%] mb-2 p-2.5 bg-slate-50 border border-slate-200 rounded-md text-xs space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-700">
                    <Wrench className="w-3.5 h-3.5 text-blue-700" />
                    Autonomous Tool Calls ({msg.toolCalls.length})
                  </div>
                  {msg.toolCalls.map((tc, tIdx) => (
                    <div
                      key={tIdx}
                      className="font-mono text-[11px] text-slate-600 flex items-center justify-between gap-3"
                    >
                      <span className="truncate">
                        {tc.name}({JSON.stringify(tc.args)}) → {tc.summary}
                      </span>
                      <span className="text-slate-400 tabular-nums shrink-0">
                        {tc.durationMs}ms
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div
                className={`max-w-[85%] rounded-lg px-4 py-3 text-sm whitespace-pre-wrap leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-blue-700 text-white'
                    : 'bg-slate-50 border border-slate-200 text-slate-800'
                }`}
              >
                {msg.content}
              </div>

              {msg.referencedEventIds && msg.referencedEventIds.length > 0 && (
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-slate-500">Inspect cited records:</span>
                  {msg.referencedEventIds.map((evId) => (
                    <button
                      key={evId}
                      type="button"
                      onClick={() => onJumpToEventId(evId)}
                      className="font-mono text-blue-700 hover:underline cursor-pointer"
                    >
                      {evId}
                    </button>
                  ))}
                </div>
              )}

              <span className="mt-1 text-[11px] font-mono text-slate-400 tabular-nums">
                {new Date(msg.timestamp).toLocaleTimeString()}
              </span>
            </div>
          ))}

          {loading && (
            <div className="text-xs text-slate-500 font-mono">
              Agent 12 is planning and executing tools against SQLite & camera feeds...
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendQuery(input);
          }}
          className="p-4 border-t border-slate-200 flex items-center gap-3"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask Agent 12 to inspect a camera, run the watchdog, or investigate pending events..."
            className="flex-1 px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            Dispatch Agent
          </button>
        </form>
      </div>
    </div>
  );
}

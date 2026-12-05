import React, { useEffect, useState } from 'react';
import { RefreshCw, Send, Sparkles } from 'lucide-react';
import { askLeadershipAiChatFs, getAiInsightsFs, refreshCrossEventInsightsFs } from '../lib/firestoreStore';
import { DbUser } from '../types';

const SUGGESTED_QUESTIONS = [
  'What are the most common complaints from customers this month?',
  'Which product has received the most positive feedback?',
  'Which communities are generating the highest sales?',
  'What are customers saying about our pricing?',
  'Compare gym activations with community activations.',
  'Which competitors are being mentioned most frequently?',
];

export const AiInsightsView: React.FC<{ currentUser: DbUser }> = ({ currentUser }) => {
  const [crossEvent, setCrossEvent] = useState<any>(null);
  const [eventAnalyses, setEventAnalyses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadInsights = async () => {
    setLoading(true);
    try {
      const res = await getAiInsightsFs();
      setCrossEvent(res.crossEventInsight);
      setEventAnalyses(res.eventAnalyses || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInsights();
  }, []);

  const handleRefreshAi = async () => {
    setRefreshing(true);
    setError(null);
    try {
      const fresh = await refreshCrossEventInsightsFs(currentUser);
      setCrossEvent(fresh);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setRefreshing(false);
    }
  };

  if (loading) return <div className="p-8 text-xs text-[#526658]">Loading AI intelligence...</div>;

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#E2EAE3] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h2 className="text-base font-semibold text-[#111C14]">Cross-Event AI Intelligence Engine</h2>
        <button
          onClick={handleRefreshAi}
          disabled={refreshing}
          className="flex items-center gap-2 px-4 py-2 bg-[#166534] text-white rounded-lg text-xs font-medium hover:bg-[#14532D] cursor-pointer disabled:opacity-60 shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing ? 'Analyzing Database...' : 'Generate Fresh AI Synthesis'}
        </button>
      </div>

      {error && <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-xs text-[#991B1B]">{error}</div>}

      {!crossEvent ? (
        <div className="bg-white border border-[#E2EAE3] rounded-xl p-10 text-center space-y-2">
          <Sparkles className="w-7 h-7 text-[#166534] mx-auto" />
          <p className="text-sm font-medium text-[#111C14]">No cross-event AI synthesis generated yet</p>
        </div>
      ) : (
        <div className="space-y-5 text-xs">
          <div className="bg-white border border-[#E2EAE3] rounded-xl p-5">
            <div className="text-[11px] text-[#526658] mb-1">
              Executive Synthesis · Model: {crossEvent.modelVersion} · {new Date(crossEvent.createdAt).toLocaleString()}
            </div>
            <p className="text-sm text-[#111C14] leading-relaxed">{crossEvent.summary}</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#111C14]">Customer Intelligence</h3>
              <div>
                <div className="font-medium text-[#526658] mb-1">Top Complaints</div>
                <ul className="list-disc pl-4 space-y-1 text-[#111C14]">
                  {(crossEvent.customerIntelligence?.topComplaints || []).map((c: string, i: number) => <li key={i}>{c}</li>)}
                </ul>
              </div>
              <div>
                <div className="font-medium text-[#526658] mb-1">Packaging Opportunities</div>
                <ul className="list-disc pl-4 space-y-1 text-[#111C14]">
                  {(crossEvent.customerIntelligence?.packagingOpportunities || []).map((c: string, i: number) => <li key={i}>{c}</li>)}
                </ul>
              </div>
            </div>

            <div className="bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#111C14]">Product Intelligence</h3>
              <div>
                <div className="font-medium text-[#526658] mb-1">Strong Customer Acceptance</div>
                <ul className="list-disc pl-4 space-y-1 text-[#16A34A]">
                  {(crossEvent.productIntelligence?.topPerformingProducts || []).map((c: string, i: number) => <li key={i}>{c}</li>)}
                </ul>
              </div>
              <div>
                <div className="font-medium text-[#526658] mb-1">Availability &amp; Issue Gaps</div>
                <ul className="list-disc pl-4 space-y-1 text-[#991B1B]">
                  {[
                    ...(crossEvent.productIntelligence?.productsNeedingAttention || []),
                    ...(crossEvent.productIntelligence?.availabilityGaps || []),
                  ].map((c: string, i: number) => <li key={i}>{c}</li>)}
                </ul>
              </div>
            </div>

            <div className="bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#111C14]">Location Intelligence</h3>
              <p className="text-[#111C14]">{crossEvent.locationIntelligence?.formatComparison}</p>
              <div>
                <div className="font-medium text-[#526658] mb-1">High-Performing Locations</div>
                <ul className="list-disc pl-4 space-y-1">
                  {(crossEvent.locationIntelligence?.highPerformingLocations || []).map((c: string, i: number) => <li key={i}>{c}</li>)}
                </ul>
              </div>
              <div>
                <div className="font-medium text-[#526658] mb-1">Complaint Hotspots</div>
                <ul className="list-disc pl-4 space-y-1">
                  {(crossEvent.locationIntelligence?.complaintHotspots || []).map((c: string, i: number) => <li key={i}>{c}</li>)}
                </ul>
              </div>
            </div>

            <div className="bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#111C14]">Competitor &amp; Marketing Intelligence</h3>
              <p className="text-[#111C14]">{crossEvent.competitorIntelligence?.pricingPatterns}</p>
              <div>
                <div className="font-medium text-[#526658] mb-1">Recommended Future Marketing Actions</div>
                <ul className="list-disc pl-4 space-y-1 text-[#166534]">
                  {(crossEvent.marketingIntelligence?.recommendedActions || []).map((c: string, i: number) => <li key={i}>{c}</li>)}
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}

      {eventAnalyses.length > 0 && (
        <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E2EAE3] text-sm font-semibold text-[#111C14]">
            Event-Level AI Analyses ({eventAnalyses.length})
          </div>
          <div className="divide-y divide-[#E2EAE3]">
            {eventAnalyses.map((a) => (
              <div key={a.id} className="p-4 text-xs space-y-1">
                <div className="font-medium text-[#111C14]">
                  <span className="font-mono text-[#166534]">{a.eventCode}</span> · {a.eventName}
                </div>
                <p className="text-[#526658] leading-relaxed">{a.summary}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

interface ChatMsg {
  role: 'user' | 'assistant';
  text: string;
  evidence?: { sourceType: string; reference: string; detail: string }[];
  dataLimitations?: string;
}

export const AiChatView: React.FC = () => {
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  const sendQuestion = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed || sending) return;
    setInput('');
    const nextHistory = [...messages, { role: 'user' as const, text: trimmed }];
    setMessages(nextHistory);
    setSending(true);
    try {
      const res = await askLeadershipAiChatFs(
        trimmed,
        nextHistory.map((m) => ({ role: m.role, text: m.text }))
      );
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: res.answer,
          evidence: res.evidence,
          dataLimitations: res.dataLimitations,
        },
      ]);
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: `Unable to query AI assistant: ${err.message}` },
      ]);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-4 bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-3 text-xs">
        <h3 className="text-sm font-semibold text-[#111C14]">Executive Prompts</h3>
        <div className="space-y-2">
          {SUGGESTED_QUESTIONS.map((q) => (
            <button
              key={q}
              onClick={() => sendQuestion(q)}
              className="w-full text-left p-3 rounded-lg border border-[#E2EAE3] bg-[#F8FAF8] hover:bg-[#EDF5EF] text-[#111C14] transition-colors cursor-pointer"
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      <div className="lg:col-span-8 bg-white border border-[#E2EAE3] rounded-xl flex flex-col h-[620px]">
        <div className="px-5 py-3.5 border-b border-[#E2EAE3] flex items-center justify-between">
          <span className="text-sm font-semibold text-[#111C14]">Sids Farm Leadership Intelligence Assistant</span>
          <span className="text-[11px] text-[#526658]">Grounded in Live Database</span>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {messages.map((m, idx) => (
            <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[85%] rounded-xl p-4 space-y-2.5 ${
                  m.role === 'user'
                    ? 'bg-[#166534] text-white'
                    : 'bg-[#F8FAF8] border border-[#E2EAE3] text-[#111C14]'
                }`}
              >
                <p className="leading-relaxed whitespace-pre-line">{m.text}</p>

                {m.evidence && m.evidence.length > 0 && (
                  <div className="pt-2 border-t border-[#E2EAE3] space-y-1.5">
                    <div className="text-[11px] font-semibold text-[#166534]">Database Evidence</div>
                    {m.evidence.map((ev, i) => (
                      <div key={i} className="text-[11px] text-[#526658]">
                        <span className="font-mono font-medium text-[#111C14]">
                          [{ev.sourceType}: {ev.reference}]
                        </span>{' '}
                        {ev.detail}
                      </div>
                    ))}
                  </div>
                )}

                {m.dataLimitations && (
                  <div className="text-[11px] text-[#6B7F71] italic">Note: {m.dataLimitations}</div>
                )}
              </div>
            </div>
          ))}
          {sending && (
            <div className="text-xs text-[#526658]">Analyzing database records...</div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendQuestion(input);
          }}
          className="p-3 border-t border-[#E2EAE3] flex gap-2"
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about customer complaints, product feedback, community sales, competitors..."
            className="flex-1 px-3 py-2 border border-[#E2EAE3] rounded-lg text-xs focus:outline-none focus:border-[#166534]"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="flex items-center gap-1.5 px-4 py-2 bg-[#166534] text-white rounded-lg text-xs font-medium hover:bg-[#14532D] disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            Ask
          </button>
        </form>
      </div>
    </div>
  );
};

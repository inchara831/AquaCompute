import { useEffect, useState } from 'react';
import { api, ApiRequestError } from '../api/client';
import type {
  AquaMindAskResponse,
  AquaMindBriefResponse,
  AquaMindStatusResponse,
  ResourceOverviewResponse,
} from '../types/api';

interface AquaMindPanelProps {
  status: AquaMindStatusResponse | null;
  hasLiveMetrics: boolean;
  overview?: ResourceOverviewResponse | null;
}

const STARTER_QUESTIONS = [
  'Explain this dashboard and water footprint estimate in simple English.',
  'Why is this resource using this amount of water?',
  'How can I reduce cloud water consumption safely?',
];

export function AquaMindPanel({ status, hasLiveMetrics, overview }: AquaMindPanelProps) {
  const [question, setQuestion] = useState(STARTER_QUESTIONS[0]);
  const [includeLive, setIncludeLive] = useState(hasLiveMetrics);
  const [answer, setAnswer] = useState<AquaMindAskResponse | null>(null);
  const [brief, setBrief] = useState<AquaMindBriefResponse | null>(null);
  const [briefLoading, setBriefLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (hasLiveMetrics) setIncludeLive(true);
  }, [hasLiveMetrics]);

  async function handleExplainCurrentServer() {
    if (!overview) return;
    setBriefLoading(true);
    setError(null);
    try {
      const resp = await api.generateAquaMindBrief({
        instance_id: overview.resource_id,
        use_live_metrics: true,
        window_hours: overview.window_hours,
        ask_aquamind: status?.status === 'configured',
      });
      setBrief(resp);
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.message
          : 'Could not generate a plain-English server brief.'
      );
    } finally {
      setBriefLoading(false);
    }
  }

  async function submitQuestion(text: string) {
    setLoading(true);
    setError(null);
    try {
      const resp = await api.askAquaMind({
        question: text,
        include_live_metrics: includeLive,
      });
      setAnswer(resp);
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? err.message
          : 'Could not reach the AquaMind assistant.'
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="card" aria-labelledby="aquamind-heading">
      <div className="card-header">
        <h2 id="aquamind-heading">AquaMind Sustainability Guide</h2>
        {status?.status === 'configured' ? (
          <span className="badge badge-estimate">Knowledge Base Ready</span>
        ) : (
          <span className="badge badge-simulated">Setup Needed</span>
        )}
      </div>
      <p className="muted">
        Ask questions in plain English. AquaMind uses retrieved sustainability documents (via Amazon
        Bedrock Knowledge Bases) together with your active AWS metrics when available.
      </p>

      {overview && (
        <div className="card card-champagne" style={{ marginBottom: 14 }}>
          <div className="card-header">
            <strong>Plain-English Summary for {overview.resource_name || overview.resource_id}</strong>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void handleExplainCurrentServer()}
              disabled={briefLoading}
            >
              {briefLoading ? 'Generating Brief...' : 'Generate Full AquaMind Brief'}
            </button>
          </div>
          <p style={{ margin: '4px 0 6px' }}>{overview.plain_english_why}</p>
          <p className="muted" style={{ margin: 0 }}>
            <strong>Recommended step:</strong> {overview.top_action_title} — {overview.top_action_summary}
          </p>
          {brief && (
            <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid #d9c7a3' }}>
              {brief.aquamind_status === 'answered' && brief.aquamind_answer ? (
                <>
                  <p style={{ whiteSpace: 'pre-line', margin: '0 0 6px' }}>{brief.aquamind_answer}</p>
                  {brief.aquamind_citations.length > 0 && (
                    <div className="muted">
                      Sources: {brief.aquamind_citations.map((c) => c.source_uri ?? 'KB Document').join(', ')}
                    </div>
                  )}
                </>
              ) : (
                <p className="muted" style={{ margin: 0 }}>
                  {brief.aquamind_message}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {status?.status !== 'configured' && (
        <div className="banner banner-setup">
          <strong>AquaMind Knowledge Base is not configured yet.</strong>
          <p style={{ margin: '6px 0' }}>
            To enable document-backed answers and citations without guessing, complete these steps:
          </p>
          <ul style={{ margin: '4px 0 0 18px' }}>
            {(
              status?.setup_instructions ?? [
                'Set BEDROCK_KB_ID, BEDROCK_MODEL_ID, and BEDROCK_REGION in backend/.env.',
              ]
            ).map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="chip-row" aria-label="Suggested questions">
        {STARTER_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            className="chip-btn"
            onClick={() => {
              setQuestion(q);
              if (status?.status === 'configured') {
                void submitQuestion(q);
              }
            }}
          >
            {q}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitQuestion(question);
        }}
      >
        <div className="field">
          <label htmlFor="aquamind-input">Your question</label>
          <textarea
            id="aquamind-input"
            rows={3}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
        </div>
        <div className="control-group" style={{ marginTop: 10 }}>
          <label style={{ fontSize: '0.88rem' }}>
            <input
              type="checkbox"
              checked={includeLive}
              onChange={(e) => setIncludeLive(e.target.checked)}
            />{' '}
            Include live AWS server metrics when available
          </label>
          <button
            type="submit"
            className="btn-primary"
            disabled={loading || question.trim().length < 3}
          >
            {loading ? 'Thinking...' : 'Ask AquaMind'}
          </button>
        </div>
      </form>

      {error && (
        <div className="banner banner-error" style={{ marginTop: 12 }}>
          {error}
        </div>
      )}

      {answer && (
        <div className="card card-champagne" style={{ marginTop: 14, marginBottom: 0 }}>
          <div className="card-header">
            <strong>AquaMind Explanation</strong>
            <span className="badge badge-advisory">
              {answer.live_metrics_included ? 'Grounded + Live Metrics' : 'Grounded in Sources'}
            </span>
          </div>
          <p style={{ whiteSpace: 'pre-line', marginTop: 4 }}>{answer.answer}</p>
          <p className="muted">{answer.provenance_note}</p>
          {answer.citations.length > 0 ? (
            <details>
              <summary style={{ cursor: 'pointer', color: '#064E3B', fontWeight: 600 }}>
                View Sources & Citations ({answer.citations.length})
              </summary>
              <ul>
                {answer.citations.map((c, idx) => (
                  <li key={`${c.source_uri ?? 'src'}-${idx}`} style={{ marginBottom: 6 }}>
                    <strong>{c.source_uri ?? 'Knowledge Base Document'}</strong>: {c.excerpt}
                  </li>
                ))}
              </ul>
            </details>
          ) : (
            <p className="muted">No matching source citations were returned for this question.</p>
          )}
        </div>
      )}
    </section>
  );
}

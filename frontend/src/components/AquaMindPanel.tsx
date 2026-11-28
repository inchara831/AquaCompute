import { useState } from 'react';
import { api, ApiRequestError } from '../api/client';
import type { AquaMindAskResponse, AquaMindStatusResponse } from '../types/api';

interface AquaMindPanelProps {
  status: AquaMindStatusResponse | null;
}

export function AquaMindPanel({ status }: AquaMindPanelProps) {
  const [question, setQuestion] = useState(
    'How does WUE relate to EC2 utilization and right-sizing?'
  );
  const [includeLive, setIncludeLive] = useState(true);
  const [answer, setAnswer] = useState<AquaMindAskResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleAsk(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const resp = await api.askAquaMind({
        question,
        include_live_metrics: includeLive,
      });
      setAnswer(resp);
    } catch (err) {
      setError(
        err instanceof ApiRequestError
          ? `${err.errorCode}: ${err.message}`
          : 'Failed to reach AquaMind endpoint.'
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="panel" aria-labelledby="aquamind-heading">
      <div className="panel-header">
        <h2 id="aquamind-heading">AquaMind RAG Assistant (Person 1 Integration)</h2>
        {status?.status === 'configured' ? (
          <span className="badge badge-calculated">Bedrock KB Configured</span>
        ) : (
          <span className="badge badge-warn">Not Configured</span>
        )}
      </div>

      {status?.status !== 'configured' ? (
        <div className="notice notice-warn">
          <strong>Amazon Bedrock Knowledge Base is not configured.</strong>
          <ul>
            {(status?.setup_instructions ?? ['Set BEDROCK_KB_ID and BEDROCK_REGION in backend/.env.']).map(
              (step) => (
                <li key={step}>{step}</li>
              )
            )}
          </ul>
        </div>
      ) : (
        <p className="muted">
          Model: <code>{status.model_id}</code> in region <code>{status.bedrock_region}</code>
        </p>
      )}

      <form onSubmit={handleAsk}>
        <textarea
          rows={3}
          style={{ width: '100%', boxSizing: 'border-box' }}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <div className="controls-row" style={{ marginTop: 8 }}>
          <label>
            <input
              type="checkbox"
              checked={includeLive}
              onChange={(e) => setIncludeLive(e.target.checked)}
            />{' '}
            Attach live EC2 metrics (when configured)
          </label>
          <button type="submit" disabled={loading || question.trim().length < 3}>
            {loading ? 'Querying Bedrock...' : 'Ask AquaMind'}
          </button>
        </div>
      </form>

      {error && (
        <div className="notice notice-error" style={{ marginTop: 10 }}>
          {error}
        </div>
      )}

      {answer && (
        <div style={{ marginTop: 12 }}>
          <p>{answer.answer}</p>
          <p className="muted">{answer.provenance_note}</p>
          {answer.citations.length > 0 && (
            <details>
              <summary>Citations ({answer.citations.length})</summary>
              <ul>
                {answer.citations.map((c, idx) => (
                  <li key={`${c.source_uri ?? 'src'}-${idx}`}>
                    <strong>{c.source_uri ?? 'Unspecified source'}</strong>: {c.excerpt}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </section>
  );
}

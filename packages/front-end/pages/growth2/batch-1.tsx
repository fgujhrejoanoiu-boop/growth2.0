import React, { useCallback, useEffect, useState } from "react";

type Batch1FeatureKey =
  | "llm-prompt-agent-multi-arm-evals"
  | "sub-5ms-edge-flag-evaluation-workers"
  | "cuped-ml-variance-reduction"
  | "always-valid-sequential-testing"
  | "deep-contextual-slate-bandits-v2";

interface Growth2RecordItem {
  readonly id: string;
  readonly featureId: string;
  readonly name: string;
  readonly status: string;
  readonly version: number;
  readonly auditChecksum: string;
  readonly serverLatencyMs: number;
}

const FEATURES: readonly {
  readonly id: string;
  readonly slug: Batch1FeatureKey;
  readonly label: string;
  readonly defaultPayload: Record<string, unknown>;
}[] = [
  {
    id: "R16-F01",
    slug: "llm-prompt-agent-multi-arm-evals",
    label: "LLM Prompt & Agent Multi-Arm Evals",
    defaultPayload: {
      name: "Prompt Eval Run",
      experimentKey: "exp_prompt_v1",
      arms: [
        {
          armId: "control",
          promptTemplate: "Summarize concisely.",
          modelName: "gemini-2.5-flash",
          scores: [0.72, 0.75, 0.78],
          tokenUsage: 420,
        },
        {
          armId: "treatment",
          promptTemplate: "Summarize concisely with structured bullets.",
          modelName: "gemini-2.5-pro",
          scores: [0.85, 0.88, 0.91],
          tokenUsage: 510,
        },
      ],
      tokenBudgetLimit: 50000,
    },
  },
  {
    id: "R16-F02",
    slug: "sub-5ms-edge-flag-evaluation-workers",
    label: "Sub-5ms Edge Flag Evaluation Workers",
    defaultPayload: {
      name: "Checkout Edge Flag",
      flagKey: "checkout_fast_path",
      subjectId: "usr_1001",
      attributes: { plan: "pro", region: "us-east" },
      rules: [{ attribute: "plan", operator: "eq", value: "pro" }],
      rolloutPercentage: 100,
      enabledValue: { variant: "fast" },
      defaultValue: { variant: "control" },
    },
  },
  {
    id: "R16-F03",
    slug: "cuped-ml-variance-reduction",
    label: "CUPED++ ML Variance Reduction",
    defaultPayload: {
      name: "Revenue CUPED Adjustment",
      metricKey: "rev_per_user",
      observations: [
        { unitId: "u1", preMetricX: 10, postMetricY: 12 },
        { unitId: "u2", preMetricX: 20, postMetricY: 23 },
        { unitId: "u3", preMetricX: 30, postMetricY: 31 },
      ],
      ridgeLambda: 0.01,
    },
  },
  {
    id: "R16-F04",
    slug: "always-valid-sequential-testing",
    label: "Always-Valid Sequential Testing",
    defaultPayload: {
      name: "mSPRT Conversion Check",
      experimentKey: "exp_signup_flow",
      controlN: 2000,
      treatmentN: 2000,
      controlMean: 0.12,
      treatmentMean: 0.155,
      controlVariance: 0.1056,
      treatmentVariance: 0.1309,
      alpha: 0.05,
      tauSq: 0.01,
    },
  },
  {
    id: "R16-F05",
    slug: "deep-contextual-slate-bandits-v2",
    label: "Deep Contextual & Slate Bandits v2",
    defaultPayload: {
      name: "Homepage Slate Ranking",
      policyKey: "home_slate_v2",
      contextVector: [0.8, 0.2, 0.5],
      explorationAlpha: 0.5,
      slateSize: 2,
      arms: [
        {
          armId: "card_a",
          weights: [0.9, 0.1, 0.3],
          bias: 0.1,
          uncertaintyVariance: 0.05,
        },
        {
          armId: "card_b",
          weights: [0.4, 0.7, 0.2],
          bias: 0.05,
          uncertaintyVariance: 0.08,
        },
      ],
      policyNodes: [
        { id: "guard", ruleType: "eligibility" },
        { id: "rank", ruleType: "linucb" },
      ],
      policyEdges: [{ from: "guard", to: "rank" }],
    },
  },
];

export default function Growth2Batch1ConsolePage(): React.ReactElement {
  const [selectedSlug, setSelectedSlug] = useState<Batch1FeatureKey>(
    FEATURES[0].slug,
  );
  const [apiKey, setApiKey] = useState<string>("");
  const [recordName, setRecordName] = useState<string>(
    String(FEATURES[0].defaultPayload.name ?? "New Run"),
  );
  const [records, setRecords] = useState<Growth2RecordItem[]>([]);
  const [degraded, setDegraded] = useState<boolean>(false);
  const [totalTokens, setTotalTokens] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const selectedFeature =
    FEATURES.find((f) => f.slug === selectedSlug) ?? FEATURES[0];

  const authHeaders = useCallback(
    (includeIdempotency = false): Record<string, string> => {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (apiKey.trim().length > 0) {
        headers["x-api-key"] = apiKey.trim();
      }
      if (includeIdempotency) {
        headers["Idempotency-Key"] =
          `ui-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      }
      return headers;
    },
    [apiKey],
  );

  const loadRecords = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const resp = await fetch(`/api/v2/growth2_0/${selectedSlug}`, {
        method: "GET",
        credentials: "include",
        headers: authHeaders(false),
      });
      const data = (await resp.json()) as {
        records?: Growth2RecordItem[];
        degraded?: boolean;
        totalTokensConsumed?: number;
        error?: { message?: string };
      };
      if (!resp.ok) {
        setErrorMsg(data.error?.message ?? `Request failed (${resp.status})`);
        setRecords([]);
        return;
      }
      setRecords(data.records ?? []);
      setDegraded(Boolean(data.degraded));
      setTotalTokens(data.totalTokensConsumed ?? 0);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [authHeaders, selectedSlug]);

  useEffect(() => {
    setRecordName(String(selectedFeature.defaultPayload.name ?? "New Run"));
  }, [selectedFeature]);

  const handleCreate = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const payload = {
        ...selectedFeature.defaultPayload,
        name: recordName.trim() || "Untitled Run",
      };
      const resp = await fetch(`/api/v2/growth2_0/${selectedSlug}`, {
        method: "POST",
        credentials: "include",
        headers: authHeaders(true),
        body: JSON.stringify(payload),
      });
      const data = (await resp.json()) as {
        record?: Growth2RecordItem;
        error?: { message?: string };
      };
      if (!resp.ok) {
        setErrorMsg(data.error?.message ?? `Create failed (${resp.status})`);
        return;
      }
      setStatusMsg(`Created ${data.record?.id ?? "record"} successfully.`);
      await loadRecords();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  };

  const handleRename = async (item: Growth2RecordItem): Promise<void> => {
    setLoading(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const resp = await fetch(`/api/v2/growth2_0/${selectedSlug}/${item.id}`, {
        method: "PATCH",
        credentials: "include",
        headers: authHeaders(false),
        body: JSON.stringify({
          name: `${item.name} (v${item.version + 1})`,
          expectedVersion: item.version,
        }),
      });
      const data = (await resp.json()) as { error?: { message?: string } };
      if (!resp.ok) {
        setErrorMsg(data.error?.message ?? `Update failed (${resp.status})`);
        return;
      }
      setStatusMsg(`Updated ${item.id} to version ${item.version + 1}.`);
      await loadRecords();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (item: Growth2RecordItem): Promise<void> => {
    setLoading(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const resp = await fetch(`/api/v2/growth2_0/${selectedSlug}/${item.id}`, {
        method: "DELETE",
        credentials: "include",
        headers: authHeaders(false),
      });
      const data = (await resp.json()) as { error?: { message?: string } };
      if (!resp.ok) {
        setErrorMsg(data.error?.message ?? `Delete failed (${resp.status})`);
        return;
      }
      setStatusMsg(`Archived ${item.id} (usage ledger preserved).`);
      await loadRecords();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  };

  const handleToggleDegraded = async (): Promise<void> => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const resp = await fetch(
        `/api/v2/growth2_0/${selectedSlug}/degraded-mode`,
        {
          method: "PUT",
          credentials: "include",
          headers: authHeaders(false),
          body: JSON.stringify({ degraded: !degraded }),
        },
      );
      const data = (await resp.json()) as {
        degraded?: boolean;
        error?: { message?: string };
      };
      if (!resp.ok) {
        setErrorMsg(data.error?.message ?? `Toggle failed (${resp.status})`);
        return;
      }
      setDegraded(Boolean(data.degraded));
      setStatusMsg(
        `Tenant mode set to ${data.degraded ? "DEGRADED_FALLBACK" : "HEALTHY"}.`,
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main style={{ maxWidth: 960, margin: "2rem auto", padding: "0 1rem" }}>
      <h1>
        Growth 2.0 Production Control Plane — Batch 1 (R16-F01 to R16-F05)
      </h1>
      <p>
        Status:{" "}
        <strong role="status">
          {degraded ? "DEGRADED_FALLBACK" : "HEALTHY"}
        </strong>{" "}
        | Immutable Usage Ledger Tokens: <strong>{totalTokens}</strong>
      </p>

      <section aria-label="Authentication and Feature Selector">
        <label htmlFor="growth2-feature-select">Feature Module: </label>
        <select
          id="growth2-feature-select"
          value={selectedSlug}
          onChange={(e) => setSelectedSlug(e.target.value as Batch1FeatureKey)}
        >
          {FEATURES.map((f) => (
            <option key={f.slug} value={f.slug}>
              {f.id} — {f.label}
            </option>
          ))}
        </select>

        <div style={{ marginTop: "0.75rem" }}>
          <label htmlFor="growth2-api-key">API Key (or active session): </label>
          <input
            id="growth2-api-key"
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="secret_..."
          />
          <button
            type="button"
            onClick={() => void loadRecords()}
            disabled={loading}
            style={{ marginLeft: "0.5rem" }}
          >
            Refresh Records
          </button>
          <button
            type="button"
            onClick={() => void handleToggleDegraded()}
            disabled={loading}
            style={{ marginLeft: "0.5rem" }}
          >
            Toggle Degraded Mode
          </button>
        </div>
      </section>

      <form
        onSubmit={(e) => void handleCreate(e)}
        style={{ marginTop: "1rem" }}
      >
        <label htmlFor="growth2-record-name">Run Name: </label>
        <input
          id="growth2-record-name"
          type="text"
          value={recordName}
          onChange={(e) => setRecordName(e.target.value)}
          required
        />
        <button
          type="submit"
          disabled={loading}
          style={{ marginLeft: "0.5rem" }}
        >
          Execute & Persist ({selectedFeature.id})
        </button>
      </form>

      {loading && <p aria-live="polite">Loading...</p>}
      {errorMsg && (
        <p role="alert" style={{ color: "#b91c1c" }}>
          Error: {errorMsg}
        </p>
      )}
      {statusMsg && (
        <p role="status" style={{ color: "#15803d" }}>
          {statusMsg}
        </p>
      )}

      <section
        aria-label="Persisted Feature Records"
        style={{ marginTop: "1.5rem" }}
      >
        <h2>Persisted Records ({records.length})</h2>
        {records.length === 0 ? (
          <p>No active records found for {selectedFeature.id}.</p>
        ) : (
          <ul>
            {records.map((item) => (
              <li key={item.id} style={{ marginBottom: "0.75rem" }}>
                <strong>{item.name}</strong> ({item.id}) — v{item.version} [
                {item.status}] | Latency: {item.serverLatencyMs}ms | SHA-256:{" "}
                <code>{item.auditChecksum.slice(0, 12)}</code>
                <button
                  type="button"
                  onClick={() => void handleRename(item)}
                  disabled={loading}
                  style={{ marginLeft: "0.5rem" }}
                >
                  Update (Optimistic Lock)
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(item)}
                  disabled={loading}
                  style={{ marginLeft: "0.5rem" }}
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

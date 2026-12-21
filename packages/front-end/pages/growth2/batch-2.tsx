import React, { useCallback, useEffect, useState } from "react";

type Batch2FeatureSlug =
  | "switchback"
  | "guardrails"
  | "sql-optimizer"
  | "rebac"
  | "ai-router";

interface Batch2Record {
  id: string;
  featureId: string;
  name: string;
  status: string;
  version: number;
  auditChecksum: string;
  decisionHmac: string;
  serverLatencyMs: number;
  createdAt: string;
  result: Record<string, unknown>;
}

const FEATURE_TABS: ReadonlyArray<{
  slug: Batch2FeatureSlug;
  roadmapSlug: string;
  featureId: string;
  label: string;
  samplePayload: Record<string, unknown>;
}> = [
  {
    slug: "switchback",
    roadmapSlug: "switchback-geo-lift-causal-engine",
    featureId: "R16-F06",
    label: "R16-F06 Switchback & Geo-Lift",
    samplePayload: {
      name: "West Coast Switchback Lift",
      experimentKey: "exp_geo_switchback_v1",
      periods: [
        {
          periodId: "p1",
          regionId: "us-west",
          treatment: true,
          outcome: 125,
          prePeriodBaseline: 100,
        },
        {
          periodId: "p2",
          regionId: "us-west",
          treatment: true,
          outcome: 128,
          prePeriodBaseline: 101,
        },
        {
          periodId: "p3",
          regionId: "us-east",
          treatment: false,
          outcome: 102,
          prePeriodBaseline: 100,
        },
        {
          periodId: "p4",
          regionId: "us-east",
          treatment: false,
          outcome: 101,
          prePeriodBaseline: 100,
        },
      ],
      alpha: 0.05,
    },
  },
  {
    slug: "guardrails",
    roadmapSlug: "r07-real-time-guardrail-auto-rollback",
    featureId: "R16-F07",
    label: "R16-F07 Guardrail Rollback",
    samplePayload: {
      name: "Checkout Error Guardrail",
      experimentKey: "exp_checkout_v2",
      targetService: "checkout-api",
      guardrails: [
        {
          metricKey: "checkout_error_rate",
          baselineMean: 0.01,
          treatmentMean: 0.025,
          stdError: 0.002,
          maxRegressionPct: 20,
          direction: "higher_is_worse",
        },
      ],
      retryAttempt: 1,
      recentTargetFailures: 0,
    },
  },
  {
    slug: "sql-optimizer",
    roadmapSlug: "warehouse-incremental-sql-optimizer",
    featureId: "R16-F08",
    label: "R16-F08 SQL Optimizer",
    samplePayload: {
      name: "Daily Events Incremental Plan",
      queryKey: "q_daily_events",
      sql: "SELECT user_id, revenue FROM analytics.events",
      partitionColumn: "event_date",
      watermarkIso: "2026-12-01T00:00:00Z",
      estimatedFullScanBytes: 1000000000,
      maxMemoryMb: 512,
    },
  },
  {
    slug: "rebac",
    roadmapSlug: "r22-authzed-rebac-tenant-isolation",
    featureId: "R16-F09",
    label: "R16-F09 ReBAC Isolation",
    samplePayload: {
      name: "Experiment Edit Check",
      subject: "user:alice",
      relation: "edit",
      object: "experiment:exp_1",
      tuples: [
        {
          tenantId: "org_default",
          subject: "user:alice",
          relation: "admin",
          object: "experiment:exp_1",
        },
      ],
      impliedRelations: [{ from: "admin", to: "edit" }],
    },
  },
  {
    slug: "ai-router",
    roadmapSlug: "r38-unified-ai-router-dlp-guardrails",
    featureId: "R16-F10",
    label: "R16-F10 AI Router & DLP",
    samplePayload: {
      name: "Support Summary Route",
      routeKey: "route_support_summary",
      prompt:
        "Summarize ticket for user alice@example.com without leaking PII.",
      dlpMode: "redact",
      maxCostPer1kTokens: 0.02,
      maxLatencyMs: 800,
      candidates: [
        {
          provider: "google",
          model: "gemini-2.5-flash",
          costPer1kTokens: 0.002,
          p99LatencyMs: 240,
          qualityScore: 0.91,
          healthy: true,
        },
        {
          provider: "anthropic",
          model: "claude-sonnet",
          costPer1kTokens: 0.015,
          p99LatencyMs: 620,
          qualityScore: 0.94,
          healthy: true,
        },
      ],
    },
  },
];

export default function Growth2Batch2ConsolePage(): React.ReactElement {
  const [activeSlug, setActiveSlug] = useState<Batch2FeatureSlug>("switchback");
  const [apiKey, setApiKey] = useState<string>("");
  const [records, setRecords] = useState<Batch2Record[]>([]);
  const [degraded, setDegraded] = useState<boolean>(false);
  const [totalUnits, setTotalUnits] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [payloadText, setPayloadText] = useState<string>(
    JSON.stringify(FEATURE_TABS[0].samplePayload, null, 2),
  );

  const activeTab =
    FEATURE_TABS.find((t) => t.slug === activeSlug) ?? FEATURE_TABS[0];

  const buildHeaders = useCallback(
    (includeIdempotency = false): Record<string, string> => {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (apiKey.trim().length > 0) {
        headers["x-api-key"] = apiKey.trim();
      }
      if (includeIdempotency) {
        headers["Idempotency-Key"] = `ui_${activeSlug}_${Date.now()}`;
      }
      return headers;
    },
    [apiKey, activeSlug],
  );

  const loadRecords = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/v2/growth2_0/${activeSlug}`, {
        method: "GET",
        credentials: "include",
        headers: buildHeaders(false),
      });
      const json = (await res.json()) as {
        records?: Batch2Record[];
        degraded?: boolean;
        totalUnitsConsumed?: number;
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(json.error?.message ?? `HTTP ${res.status}`);
      }
      setRecords(json.records ?? []);
      setDegraded(Boolean(json.degraded));
      setTotalUnits(Number(json.totalUnitsConsumed ?? 0));
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to load records",
      );
    } finally {
      setLoading(false);
    }
  }, [activeSlug, buildHeaders]);

  useEffect(() => {
    setPayloadText(JSON.stringify(activeTab.samplePayload, null, 2));
    setSuccessMsg(null);
    void loadRecords();
  }, [activeTab, loadRecords]);

  const handleExecute = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const parsedBody = JSON.parse(payloadText) as Record<string, unknown>;
      const res = await fetch(`/api/v2/growth2_0/${activeTab.roadmapSlug}`, {
        method: "POST",
        credentials: "include",
        headers: buildHeaders(true),
        body: JSON.stringify(parsedBody),
      });
      const json = (await res.json()) as {
        record?: Batch2Record;
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(json.error?.message ?? `HTTP ${res.status}`);
      }
      setSuccessMsg(
        `Executed ${activeTab.featureId} (${json.record?.id ?? "ok"})`,
      );
      await loadRecords();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Execution failed");
    } finally {
      setLoading(false);
    }
  };

  const handleRename = async (rec: Batch2Record): Promise<void> => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/v2/growth2_0/${activeSlug}/${rec.id}`, {
        method: "PATCH",
        credentials: "include",
        headers: buildHeaders(false),
        body: JSON.stringify({
          name: `${rec.name} (v${rec.version + 1})`,
          expectedVersion: rec.version,
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        throw new Error(json.error?.message ?? `HTTP ${res.status}`);
      }
      setSuccessMsg(`Updated ${rec.id} to version ${rec.version + 1}`);
      await loadRecords();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Update failed");
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (rec: Batch2Record): Promise<void> => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/v2/growth2_0/${activeSlug}/${rec.id}`, {
        method: "DELETE",
        credentials: "include",
        headers: buildHeaders(false),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        throw new Error(json.error?.message ?? `HTTP ${res.status}`);
      }
      setSuccessMsg(`Soft-deleted ${rec.id} (ledger preserved)`);
      await loadRecords();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setLoading(false);
    }
  };

  const handleToggleDegraded = async (): Promise<void> => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/v2/growth2_0/${activeSlug}/degraded-mode`, {
        method: "PUT",
        credentials: "include",
        headers: buildHeaders(false),
        body: JSON.stringify({ degraded: !degraded }),
      });
      const json = (await res.json()) as {
        degraded?: boolean;
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(json.error?.message ?? `HTTP ${res.status}`);
      }
      setDegraded(Boolean(json.degraded));
      setSuccessMsg(
        `Tenant degraded mode set to ${json.degraded ? "ENABLED" : "DISABLED"}`,
      );
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to toggle degraded mode",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <main style={{ maxWidth: 1080, margin: "0 auto", padding: "24px 16px" }}>
      <header style={{ marginBottom: 20 }}>
        <h1>Growth 2.0 — Batch 2 Console (R16-F06..R16-F10)</h1>
        <p>
          Status:{" "}
          <strong aria-live="polite">
            {degraded ? "DEGRADED FALLBACK" : "HEALTHY"}
          </strong>{" "}
          | Immutable Metered Units: <strong>{totalUnits}</strong>
        </p>
      </header>

      <section aria-label="Authentication" style={{ marginBottom: 16 }}>
        <label htmlFor="growth2-b2-api-key">
          API Key (optional if signed in):{" "}
        </label>
        <input
          id="growth2-b2-api-key"
          type="password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder="secret_..."
          style={{ width: 280, marginRight: 12 }}
        />
        <button
          type="button"
          onClick={() => void loadRecords()}
          disabled={loading}
        >
          Refresh
        </button>{" "}
        <button
          type="button"
          onClick={() => void handleToggleDegraded()}
          disabled={loading}
        >
          {degraded ? "Disable Degraded Mode" : "Enable Degraded Mode"}
        </button>
      </section>

      <nav
        aria-label="Batch 2 Features"
        style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}
      >
        {FEATURE_TABS.map((tab) => (
          <button
            key={tab.slug}
            type="button"
            aria-pressed={tab.slug === activeSlug}
            onClick={() => setActiveSlug(tab.slug)}
            style={{
              fontWeight: tab.slug === activeSlug ? 700 : 400,
              padding: "6px 12px",
            }}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {errorMsg && (
        <div role="alert" style={{ color: "#b91c1c", marginBottom: 12 }}>
          Error: {errorMsg}
        </div>
      )}
      {successMsg && (
        <div role="status" style={{ color: "#15803d", marginBottom: 12 }}>
          {successMsg}
        </div>
      )}

      <form
        onSubmit={(e) => void handleExecute(e)}
        style={{ marginBottom: 24 }}
      >
        <label
          htmlFor="growth2-b2-payload"
          style={{ display: "block", marginBottom: 6 }}
        >
          Execution Payload ({activeTab.featureId} —{" "}
          <code>/api/v2/growth2_0/{activeTab.roadmapSlug}</code>)
        </label>
        <textarea
          id="growth2-b2-payload"
          rows={10}
          value={payloadText}
          onChange={(e) => setPayloadText(e.target.value)}
          style={{ width: "100%", fontFamily: "monospace", marginBottom: 8 }}
        />
        <button type="submit" disabled={loading}>
          {loading ? "Working..." : `Run ${activeTab.featureId}`}
        </button>
      </form>

      <section aria-label="Persisted Records">
        <h2>Persisted Records ({records.length})</h2>
        {loading && records.length === 0 ? (
          <p>Loading records...</p>
        ) : records.length === 0 ? (
          <p>No active records for {activeTab.featureId} yet.</p>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th align="left">ID</th>
                <th align="left">Name</th>
                <th align="left">Status</th>
                <th align="left">Ver</th>
                <th align="left">Checksum</th>
                <th align="left">Actions</th>
              </tr>
            </thead>
            <tbody>
              {records.map((rec) => (
                <tr key={rec.id} style={{ borderTop: "1px solid #e5e7eb" }}>
                  <td>
                    <code>{rec.id}</code>
                  </td>
                  <td>{rec.name}</td>
                  <td>{rec.status}</td>
                  <td>v{rec.version}</td>
                  <td>
                    <code>{rec.auditChecksum.slice(0, 12)}…</code>
                  </td>
                  <td>
                    <button
                      type="button"
                      onClick={() => void handleRename(rec)}
                      disabled={loading}
                    >
                      Bump Version
                    </button>{" "}
                    <button
                      type="button"
                      onClick={() => void handleDelete(rec)}
                      disabled={loading}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}

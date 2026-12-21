import React, { useCallback, useEffect, useState } from "react";

type Batch5FeatureSlug =
  | "edge-caching"
  | "crdt-collab"
  | "embedded-analytics"
  | "pdf-export"
  | "feature-flags-sdk";

interface Batch5Record {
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
  slug: Batch5FeatureSlug;
  roadmapSlug: string;
  featureId: string;
  label: string;
  samplePayload: Record<string, unknown>;
}> = [
  {
    slug: "edge-caching",
    roadmapSlug: "edge-caching-streaming-latency-optimization",
    featureId: "R16-F21",
    label: "R16-F21 Edge Caching",
    samplePayload: {
      name: "SDK Payload Edge Cache",
      routeKey: "/api/v2/sdk-payload",
      baselineP95Ms: 120,
      originP95Ms: 115,
      edgeCacheHitP95Ms: 8,
      totalRequests: 10000,
      cacheHits: 8200,
      coalescedRequests: 1100,
      targetReductionPct: 40,
    },
  },
  {
    slug: "crdt-collab",
    roadmapSlug: "r11-crdt-multiplayer-co-editing-presence",
    featureId: "R16-F22",
    label: "R16-F22 CRDT Collab",
    samplePayload: {
      name: "Experiment Brief Sync",
      documentId: "exp_doc_42",
      nowEpochSec: 1797800000,
      baseState: {
        title: { value: "Checkout v1", lamport: 1, actorId: "usr_a" },
      },
      incomingOps: [
        { field: "title", value: "Checkout v2", lamport: 2, actorId: "usr_b" },
      ],
      editors: [
        {
          actorId: "usr_a",
          lastHeartbeatEpochSec: 1797799990,
          cursorField: "title",
        },
      ],
    },
  },
  {
    slug: "embedded-analytics",
    roadmapSlug: "r37-embedded-analytics-executive-dashboards",
    featureId: "R16-F23",
    label: "R16-F23 Embedded BI",
    samplePayload: {
      name: "Executive KPI Embed",
      dashboardId: "dash_exec_q4",
      viewerId: "usr_vp_growth",
      ttlSeconds: 300,
      rlsFilters: { region: "us-west" },
    },
  },
  {
    slug: "pdf-export",
    roadmapSlug: "r01-deterministic-pdf-branded-report-export",
    featureId: "R16-F24",
    label: "R16-F24 PDF Export",
    samplePayload: {
      name: "Q4 Experiment Readout PDF",
      reportTitle: "Q4 Conversion Uplift Readout",
      brandName: "StrataIQ",
      brandColorHex: "#1d4ed8",
      pdfStandard: "PDF/A-2b",
      sections: [
        {
          heading: "Executive Summary",
          body: "Treatment B improved checkout conversion by +3.4%.",
          metricCount: 4,
        },
      ],
    },
  },
  {
    slug: "feature-flags-sdk",
    roadmapSlug: "r16-feature-flags-controlled-rollout-sdk",
    featureId: "R16-F25",
    label: "R16-F25 Feature Flags SDK",
    samplePayload: {
      name: "Checkout Rollout Eval",
      flagKey: "new_checkout_flow",
      salt: "salt_2026_q4",
      subjectKey: "user_98765",
      defaultVariation: "control",
      rolloutPct: 50,
      variations: [
        { key: "treatment_a", weightPct: 50 },
        { key: "treatment_b", weightPct: 50 },
      ],
    },
  },
];

export default function Growth2Batch5ConsolePage(): React.ReactElement {
  const [activeSlug, setActiveSlug] =
    useState<Batch5FeatureSlug>("edge-caching");
  const [apiKey, setApiKey] = useState<string>("");
  const [records, setRecords] = useState<Batch5Record[]>([]);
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
        records?: Batch5Record[];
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
        record?: Batch5Record;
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

  const handleRename = async (rec: Batch5Record): Promise<void> => {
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

  const handleDelete = async (rec: Batch5Record): Promise<void> => {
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
        <h1>Growth 2.0 — Batch 5 Console (R16-F21..R16-F25)</h1>
        <p>
          Status:{" "}
          <strong aria-live="polite">
            {degraded ? "DEGRADED FALLBACK" : "HEALTHY"}
          </strong>{" "}
          | Immutable Metered Units: <strong>{totalUnits}</strong>
        </p>
      </header>

      <section aria-label="Authentication" style={{ marginBottom: 16 }}>
        <label htmlFor="growth2-b5-api-key">
          API Key (optional if signed in):{" "}
        </label>
        <input
          id="growth2-b5-api-key"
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
        aria-label="Batch 5 Features"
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
          htmlFor="growth2-b5-payload"
          style={{ display: "block", marginBottom: 6 }}
        >
          Execution Payload ({activeTab.featureId} —{" "}
          <code>/api/v2/growth2_0/{activeTab.roadmapSlug}</code>)
        </label>
        <textarea
          id="growth2-b5-payload"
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

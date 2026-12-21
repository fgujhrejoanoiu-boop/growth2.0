import React, { useCallback, useEffect, useState } from "react";

type Batch13FeatureSlug =
  | "flag-relay-airgap"
  | "sdk-conformance-suite"
  | "edge-zero-cls-compiler"
  | "canary-ramp-governor"
  | "telemetry-drop-detector";

interface Batch13Record {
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
  slug: Batch13FeatureSlug;
  roadmapSlug: string;
  featureId: string;
  label: string;
  samplePayload: Record<string, unknown>;
}> = [
  {
    slug: "flag-relay-airgap",
    roadmapSlug: "multi-region-active-active-flag-relay-air-gap-sync",
    featureId: "R16-F61",
    label: "R16-F61 Flag Relay",
    samplePayload: {
      name: "Global Active-Active Sync",
      environmentKey: "production",
      regions: [
        {
          regionId: "us-east-1",
          revisionId: 42,
          healthy: true,
          flagCount: 310,
        },
        {
          regionId: "eu-central-1",
          revisionId: 42,
          healthy: true,
          flagCount: 310,
        },
        {
          regionId: "ap-south-1",
          revisionId: 40,
          healthy: true,
          flagCount: 308,
        },
      ],
    },
  },
  {
    slug: "sdk-conformance-suite",
    roadmapSlug: "deterministic-cross-platform-sdk-conformance-suite",
    featureId: "R16-F62",
    label: "R16-F62 SDK Conformance",
    samplePayload: {
      name: "12-SDK Hash Conformance Gate",
      seed: "exp_seed_2026",
      vectors: [
        {
          vectorId: "v1",
          hashKey: "anon_user_001",
          sdkBuckets: [
            { sdkName: "ts", reportedBucket: 0.5 },
            { sdkName: "rust", reportedBucket: 0.5 },
          ],
        },
      ],
    },
  },
  {
    slug: "edge-zero-cls-compiler",
    roadmapSlug: "web-edge-zero-cls-visual-override-compiler-r05",
    featureId: "R16-F63",
    label: "R16-F63 Zero-CLS Edge",
    samplePayload: {
      name: "Hero CTA Zero-CLS Rewrite",
      experimentKey: "hero_cta_v3",
      variationKey: "variant_b",
      overrides: [
        {
          selector: "#hero-cta",
          textContent: "Start Free Trial",
          cssRule: "background:#2563eb",
        },
      ],
    },
  },
  {
    slug: "canary-ramp-governor",
    roadmapSlug: "automated-canary-ramp-schedule-blast-radius-governor",
    featureId: "R16-F64",
    label: "R16-F64 Canary Governor",
    samplePayload: {
      name: "Checkout v9 Canary Ramp",
      rolloutKey: "checkout_v9",
      currentPct: 10,
      rampSchedulePct: [1, 5, 10, 25, 50, 100],
      sampleSize: 25000,
      minSampleSize: 5000,
      baseline5xxPct: 0.1,
      observed5xxPct: 0.12,
      max5xxDeltaPct: 2,
    },
  },
  {
    slug: "telemetry-drop-detector",
    roadmapSlug: "real-time-telemetry-anomaly-telemetry-drop-detector",
    featureId: "R16-F65",
    label: "R16-F65 Telemetry Drop",
    samplePayload: {
      name: "Purchase Pixel Health",
      streamKey: "pixel_purchase_v2",
      seasonalBaselineRate: 1000,
      observedRates: [990, 1010, 985, 995],
      ewmaAlpha: 0.3,
      dropThresholdPct: 25,
    },
  },
];

export default function Growth2Batch13ConsolePage(): React.ReactElement {
  const [activeSlug, setActiveSlug] =
    useState<Batch13FeatureSlug>("flag-relay-airgap");
  const [apiKey, setApiKey] = useState<string>("");
  const [records, setRecords] = useState<Batch13Record[]>([]);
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
        records?: Batch13Record[];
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
        record?: Batch13Record;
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

  const handleRename = async (rec: Batch13Record): Promise<void> => {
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

  const handleDelete = async (rec: Batch13Record): Promise<void> => {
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
        <h1>Growth 2.0 — Batch 13 Console (Issue #3: R16-F61..R16-F65)</h1>
        <p>
          Status:{" "}
          <strong aria-live="polite">
            {degraded ? "DEGRADED FALLBACK" : "HEALTHY"}
          </strong>{" "}
          | Immutable Metered Units: <strong>{totalUnits}</strong>
        </p>
      </header>

      <section aria-label="Authentication" style={{ marginBottom: 16 }}>
        <label htmlFor="growth2-b13-api-key">
          API Key (optional if signed in):{" "}
        </label>
        <input
          id="growth2-b13-api-key"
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
        aria-label="Batch 13 Features"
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
          htmlFor="growth2-b13-payload"
          style={{ display: "block", marginBottom: 6 }}
        >
          Execution Payload ({activeTab.featureId} —{" "}
          <code>/api/v2/growth2_0/{activeTab.roadmapSlug}</code>)
        </label>
        <textarea
          id="growth2-b13-payload"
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

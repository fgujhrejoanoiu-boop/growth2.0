import React, { useCallback, useEffect, useState } from "react";

type Batch11FeatureSlug =
  | "off-policy-ips-dr"
  | "constrained-bandits"
  | "survival-bandits"
  | "edge-bandit-wasm"
  | "llm-judge-eval-matrix";

interface Batch11Record {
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
  slug: Batch11FeatureSlug;
  roadmapSlug: string;
  featureId: string;
  label: string;
  samplePayload: Record<string, unknown>;
}> = [
  {
    slug: "off-policy-ips-dr",
    roadmapSlug: "off-policy-counterfactual-evaluation-ips-dr-simulator",
    featureId: "R16-F51",
    label: "R16-F51 Off-Policy IPS/DR",
    samplePayload: {
      name: "Candidate Policy v3 Replay",
      policyKey: "pol_checkout_v3",
      propensityClip: 0.05,
      samples: [
        {
          loggedPropensity: 0.5,
          targetPropensity: 0.8,
          reward: 1,
          predictedReward: 0.7,
        },
        {
          loggedPropensity: 0.5,
          targetPropensity: 0.2,
          reward: 0,
          predictedReward: 0.2,
        },
      ],
    },
  },
  {
    slug: "constrained-bandits",
    roadmapSlug: "constrained-multi-objective-bandits-lift-margin-guard",
    featureId: "R16-F52",
    label: "R16-F52 Constrained Bandits",
    samplePayload: {
      name: "Profit-Safe Promo Bandit",
      banditKey: "bnd_promo_q4",
      minMarginFloor: 0.25,
      currentLambda: 0.5,
      dualStepSize: 0.1,
      arms: [
        {
          armId: "discount_30",
          expectedLift: 0.18,
          ucbBonus: 0.02,
          expectedMargin: 0.15,
        },
        {
          armId: "discount_10",
          expectedLift: 0.09,
          ucbBonus: 0.03,
          expectedMargin: 0.31,
        },
      ],
    },
  },
  {
    slug: "survival-bandits",
    roadmapSlug: "delayed-conversion-survival-model-bandit-rewards",
    featureId: "R16-F53",
    label: "R16-F53 Survival Bandits",
    samplePayload: {
      name: "B2B 30-Day Trial Survival",
      armId: "onboarding_guided",
      horizonDays: 30,
      hazardRatePerDay: 0.02,
      accounts: [
        {
          accountId: "acc_1",
          observedDays: 12,
          converted: true,
          conversionValue: 1200,
        },
        {
          accountId: "acc_2",
          observedDays: 10,
          converted: false,
          conversionValue: 1200,
        },
      ],
    },
  },
  {
    slug: "edge-bandit-wasm",
    roadmapSlug: "sub-10ms-edge-bandit-inference-worker-wasm",
    featureId: "R16-F54",
    label: "R16-F54 Edge Bandit WASM",
    samplePayload: {
      name: "CF Worker Hero Banner",
      workerId: "cf_edge_us_west",
      weightAgeSec: 18,
      contextVector: [1.0, 0.5, 0.2],
      arms: [
        { armId: "hero_a", bias: 0.1, weights: [0.2, 0.4, 0.1] },
        { armId: "hero_b", bias: 0.2, weights: [0.5, 0.3, 0.2] },
      ],
    },
  },
  {
    slug: "llm-judge-eval-matrix",
    roadmapSlug: "online-offline-r38-llm-as-a-judge-paired-eval-matrix",
    featureId: "R16-F55",
    label: "R16-F55 LLM Judge Matrix",
    samplePayload: {
      name: "Prompt v12 vs v13 Matrix",
      rubricKey: "rubric_helpfulness_v2",
      dlpScrubbed: true,
      pairs: [
        { pairId: "p1", forwardWinner: "B", swappedWinner: "B" },
        { pairId: "p2", forwardWinner: "A", swappedWinner: "B" },
        { pairId: "p3", forwardWinner: "B", swappedWinner: "B" },
      ],
    },
  },
];

export default function Growth2Batch11ConsolePage(): React.ReactElement {
  const [activeSlug, setActiveSlug] =
    useState<Batch11FeatureSlug>("off-policy-ips-dr");
  const [apiKey, setApiKey] = useState<string>("");
  const [records, setRecords] = useState<Batch11Record[]>([]);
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
        records?: Batch11Record[];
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
        record?: Batch11Record;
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

  const handleRename = async (rec: Batch11Record): Promise<void> => {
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

  const handleDelete = async (rec: Batch11Record): Promise<void> => {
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
        <h1>Growth 2.0 — Batch 11 Console (Issue #3: R16-F51..R16-F55)</h1>
        <p>
          Status:{" "}
          <strong aria-live="polite">
            {degraded ? "DEGRADED FALLBACK" : "HEALTHY"}
          </strong>{" "}
          | Immutable Metered Units: <strong>{totalUnits}</strong>
        </p>
      </header>

      <section aria-label="Authentication" style={{ marginBottom: 16 }}>
        <label htmlFor="growth2-b11-api-key">
          API Key (optional if signed in):{" "}
        </label>
        <input
          id="growth2-b11-api-key"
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
        aria-label="Batch 11 Features"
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
          htmlFor="growth2-b11-payload"
          style={{ display: "block", marginBottom: 6 }}
        >
          Execution Payload ({activeTab.featureId} —{" "}
          <code>/api/v2/growth2_0/{activeTab.roadmapSlug}</code>)
        </label>
        <textarea
          id="growth2-b11-payload"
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

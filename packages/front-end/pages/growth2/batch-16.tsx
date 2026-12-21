import React, { useCallback, useEffect, useState } from "react";

interface Batch16FeatureMeta {
  readonly id: "R16-F76" | "R16-F77" | "R16-F78" | "R16-F79" | "R16-F80";
  readonly title: string;
  readonly slug: string;
  readonly defaultPayload: Record<string, unknown>;
}

const FEATURES: readonly Batch16FeatureMeta[] = [
  {
    id: "R16-F76",
    title: "R18 Pricing, Paywall & Booking-Cadence Experiment Kit",
    slug: "pricing-paywall-kit",
    defaultPayload: {
      name: "Pro Retainer Pricing Test",
      experimentKey: "exp-pricing-2026-q4",
      accountId: "acct_enterprise_101",
      cohortId: "cohort_new_signups_2026_12",
      cohortOnlyRollout: true,
      legalSignOffActor: "legal.counsel@strataiq.io",
      usesDemographicProxyTargeting: false,
      priceArms: [
        {
          armKey: "control",
          stripePriceId: "price_pro_20_usd",
          monthlyPriceUsd: 20,
          bookingCadenceDays: 30,
          weightPct: 50,
        },
        {
          armKey: "treatment_quarterly",
          stripePriceId: "price_pro_24_usd",
          monthlyPriceUsd: 24,
          bookingCadenceDays: 90,
          weightPct: 50,
        },
      ],
    },
  },
  {
    id: "R16-F77",
    title: "Sovereign Postgres-Only Deployment Mode (Zero MongoDB)",
    slug: "sovereign-postgres-mode",
    defaultPayload: {
      name: "EU Sovereign PG Cutover Check",
      deploymentName: "eu-central-pg16-sovereign",
      adapterEngine: "drizzle",
      rlsEnabled: true,
      mongoDisabled: true,
      samples: [
        {
          collectionName: "experiments",
          mongoRowCount: 4200,
          postgresRowCount: 4200,
          mongoDigestHex: "aabbccdd11223344",
          postgresDigestHex: "aabbccdd11223344",
        },
      ],
    },
  },
  {
    id: "R16-F78",
    title: "Federated Privacy-Preserving Cross-Tenant Benchmarks",
    slug: "federated-dp-benchmarks",
    defaultPayload: {
      name: "B2B SaaS Q4 Win-Rate Benchmark",
      benchmarkName: "b2b-saas-win-rate-q4",
      industryVertical: "B2B_SAAS",
      optInOrgCount: 540,
      rawMeanWinRate: 0.24,
      rawMedianMdePct: 4.5,
      epsilon: 0.5,
      sensitivity: 0.02,
      deterministicSeed: "b16-dp-seed-1",
    },
  },
  {
    id: "R16-F79",
    title: "Open-Weight AI Model Research & License Gate",
    slug: "open-weight-model-matrix",
    defaultPayload: {
      name: "P6 Balanced Commercial Stack Audit",
      workloadName: "p6-balanced-eval-stack",
      requestedModels: [
        "Chronos-2",
        "Toto 2.0",
        "TabPFN-2",
        "LightGBM",
        "Qwen3-Coder-30B-A3B",
      ],
      hardwareTier: "balanced-a40-l40s",
      monthlyEvals: 250000,
      revenuePerThousandEvalsUsd: 18,
    },
  },
  {
    id: "R16-F80",
    title: "Autonomous Natural-Language AI Execution",
    slug: "autonomous-nl-execution",
    defaultPayload: {
      name: "Checkout Copy Bandit Launch",
      planTitle: "Pricing Hero 3-Variant Bandit",
      naturalLanguagePrompt:
        "Test 3 pricing-page hero variants optimizing 14-day paid conversion.",
      mcpTool: "configure_bandit_policy",
      generatedSql: "SELECT account_id, converted FROM fct_paid_conversions",
      allocatesLiveTraffic: true,
      hitlApprovedBy: "growth.pm@strataiq.io",
      killSwitchTriggered: false,
      srmPValue: 0.48,
      guardrailRegressionPct: 1.2,
      maxGuardrailRegressionPct: 5,
    },
  },
];

interface Batch16Record {
  readonly id: string;
  readonly featureId: string;
  readonly name: string;
  readonly status: string;
  readonly version: number;
  readonly result: Record<string, unknown>;
}

export default function Growth2Batch16Page(): React.ReactElement {
  const [selectedFeature, setSelectedFeature] = useState<Batch16FeatureMeta>(
    FEATURES[0],
  );
  const [apiKey, setApiKey] = useState<string>("");
  const [payloadText, setPayloadText] = useState<string>(
    JSON.stringify(FEATURES[0].defaultPayload, null, 2),
  );
  const [records, setRecords] = useState<readonly Batch16Record[]>([]);
  const [degradedMode, setDegradedMode] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const authHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (apiKey.trim().length > 0) {
      headers.Authorization = `Bearer ${apiKey.trim()}`;
    }
    return headers;
  }, [apiKey]);

  const fetchRecords = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const response = await fetch(`/api/v2/growth2/${selectedFeature.slug}`, {
        method: "GET",
        headers: authHeaders(),
        credentials: "include",
      });
      const json = (await response.json()) as {
        items?: Batch16Record[];
        degradedMode?: boolean;
        error?: { message?: string };
      };
      if (!response.ok) {
        setErrorMessage(json.error?.message ?? `HTTP ${response.status}`);
        setRecords([]);
        return;
      }
      setRecords(json.items ?? []);
      setDegradedMode(Boolean(json.degradedMode));
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to load Batch 16 records",
      );
    } finally {
      setLoading(false);
    }
  }, [authHeaders, selectedFeature.slug]);

  useEffect(() => {
    setPayloadText(JSON.stringify(selectedFeature.defaultPayload, null, 2));
    void fetchRecords();
  }, [selectedFeature, fetchRecords]);

  const handleExecute = async () => {
    setLoading(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const parsedBody = JSON.parse(payloadText) as Record<string, unknown>;
      const response = await fetch(`/api/v2/growth2/${selectedFeature.slug}`, {
        method: "POST",
        headers: {
          ...authHeaders(),
          "Idempotency-Key": `ui-${selectedFeature.id}-${Date.now()}`,
        },
        credentials: "include",
        body: JSON.stringify(parsedBody),
      });
      const json = (await response.json()) as {
        record?: Batch16Record;
        error?: { message?: string };
      };
      if (!response.ok) {
        setErrorMessage(json.error?.message ?? `HTTP ${response.status}`);
        return;
      }
      setStatusMessage(
        `Created ${selectedFeature.id} record ${json.record?.id ?? ""}`,
      );
      await fetchRecords();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Execution request failed",
      );
    } finally {
      setLoading(false);
    }
  };

  const handleArchive = async (record: Batch16Record) => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const response = await fetch(
        `/api/v2/growth2/${selectedFeature.slug}/${record.id}`,
        {
          method: "PATCH",
          headers: authHeaders(),
          credentials: "include",
          body: JSON.stringify({
            expectedVersion: record.version,
            status: "ARCHIVED",
          }),
        },
      );
      if (!response.ok) {
        const json = (await response.json()) as {
          error?: { message?: string };
        };
        setErrorMessage(json.error?.message ?? `HTTP ${response.status}`);
        return;
      }
      setStatusMessage(`Archived ${record.id} (v${record.version + 1})`);
      await fetchRecords();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Update failed");
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (recordId: string) => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const response = await fetch(
        `/api/v2/growth2/${selectedFeature.slug}/${recordId}`,
        {
          method: "DELETE",
          headers: authHeaders(),
          credentials: "include",
        },
      );
      if (!response.ok) {
        const json = (await response.json()) as {
          error?: { message?: string };
        };
        setErrorMessage(json.error?.message ?? `HTTP ${response.status}`);
        return;
      }
      setStatusMessage(`Soft-deleted ${recordId} (usage ledger preserved)`);
      await fetchRecords();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setLoading(false);
    }
  };

  const handleToggleDegraded = async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const response = await fetch(
        `/api/v2/growth2/${selectedFeature.slug}/degraded-mode`,
        {
          method: "POST",
          headers: authHeaders(),
          credentials: "include",
          body: JSON.stringify({ degraded: !degradedMode }),
        },
      );
      if (!response.ok) {
        const json = (await response.json()) as {
          error?: { message?: string };
        };
        setErrorMessage(json.error?.message ?? `HTTP ${response.status}`);
        return;
      }
      setDegradedMode(!degradedMode);
      setStatusMessage(
        !degradedMode
          ? "Tenant degraded fallback enabled"
          : "Tenant healthy mode restored",
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Degraded mode toggle failed",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <main aria-label="Growth2 Batch 16 Control Plane" style={{ padding: 24 }}>
      <h1>Growth2.0 Final Batch 16 (R16-F76 – R16-F80)</h1>
      <p role="status">
        Tenant Mode: <strong>{degradedMode ? "DEGRADED" : "HEALTHY"}</strong>
      </p>

      <section aria-label="Authentication and Feature Selector">
        <label htmlFor="g2-b16-api-key">API Key (Bearer)</label>
        <input
          id="g2-b16-api-key"
          type="password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder="secret_..."
        />
        <label htmlFor="g2-b16-feature">Feature</label>
        <select
          id="g2-b16-feature"
          value={selectedFeature.id}
          onChange={(e) => {
            const match = FEATURES.find((f) => f.id === e.target.value);
            if (match) setSelectedFeature(match);
          }}
        >
          {FEATURES.map((f) => (
            <option key={f.id} value={f.id}>
              {f.id} — {f.title}
            </option>
          ))}
        </select>
        <button type="button" onClick={() => void fetchRecords()}>
          Refresh
        </button>
        <button type="button" onClick={() => void handleToggleDegraded()}>
          {degradedMode ? "Restore Healthy" : "Enable Degraded Mode"}
        </button>
      </section>

      <section aria-label="Execute Feature Form" style={{ marginTop: 16 }}>
        <label htmlFor="g2-b16-payload">JSON Payload</label>
        <textarea
          id="g2-b16-payload"
          rows={10}
          style={{ width: "100%" }}
          value={payloadText}
          onChange={(e) => setPayloadText(e.target.value)}
        />
        <button
          type="button"
          disabled={loading}
          onClick={() => void handleExecute()}
        >
          {loading ? "Running..." : `Execute ${selectedFeature.id}`}
        </button>
      </section>

      {errorMessage ? (
        <div role="alert" style={{ color: "crimson", marginTop: 12 }}>
          {errorMessage}
        </div>
      ) : null}

      {statusMessage ? (
        <div role="status" style={{ color: "green", marginTop: 12 }}>
          {statusMessage}
        </div>
      ) : null}

      <section aria-label="Persisted Records" style={{ marginTop: 20 }}>
        <h2>Persisted Records ({records.length})</h2>
        {loading && records.length === 0 ? <p>Loading records...</p> : null}
        {!loading && records.length === 0 ? (
          <p>No records found for {selectedFeature.id}.</p>
        ) : null}
        <ul>
          {records.map((rec) => (
            <li key={rec.id} style={{ marginBottom: 12 }}>
              <strong>{rec.name}</strong> ({rec.status}, v{rec.version})
              <div>
                <button type="button" onClick={() => void handleArchive(rec)}>
                  Archive
                </button>
                <button type="button" onClick={() => void handleDelete(rec.id)}>
                  Delete
                </button>
              </div>
              <pre>{JSON.stringify(rec.result, null, 2)}</pre>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}

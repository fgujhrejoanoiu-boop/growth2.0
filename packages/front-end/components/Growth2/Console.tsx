import Link from "next/link";
import { useRouter } from "next/router";
import { useRef, useState } from "react";
import useSWR from "swr";
import { z } from "zod";
import { useAuth } from "@/services/auth";
import Button from "@/ui/Button";
import { groups } from "./catalog";
import AnalysisPanel from "./AnalysisPanel";
import styles from "./Console.module.scss";

const listing = z.object({
  total: z.number(),
  degraded: z.boolean(),
  executionAvailable: z.boolean(),
  analysisAvailable: z.boolean().optional(),
  records: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      version: z.number(),
      status: z.string(),
    }),
  ),
});

export default function Growth2Console({
  batch,
  examples,
}: {
  batch: number;
  examples: Record<string, object>;
}) {
  const router = useRouter();
  const { orgId } = useAuth();
  const features = groups.filter((f) => f.batch === batch);
  const selected = router.query.feature;
  const feature =
    selected === undefined
      ? features[0]
      : features.find((f) => f.slug === selected);
  return (
    <main className={styles.wrap}>
      <Link href="/growth2">All Growth2 features</Link>
      <h1>Batch {batch} configurations</h1>
      <nav aria-label="Features" className={styles.tabs}>
        {features.map((f) => (
          <Link
            key={f.id}
            aria-current={feature === f ? "page" : undefined}
            href={"/growth2/batch-" + batch + "?feature=" + f.slug}
          >
            {f.title}
          </Link>
        ))}
      </nav>
      {!feature ? (
        <p role="alert">Choose a feature in this batch.</p>
      ) : !orgId ? (
        <p role="status">Choose an organization to see its configurations.</p>
      ) : (
        <Editor
          key={orgId + ":" + feature.id}
          feature={feature}
          example={examples[feature.id]}
        />
      )}
    </main>
  );
}

function Editor({
  feature,
  example,
}: {
  feature: (typeof groups)[number];
  example: object;
}) {
  const { fetchRaw, orgId, ssoConnectionId } = useAuth();
  const [input, setInput] = useState("");
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const pending = useRef<{ input: string; key: string } | null>(null);
  const root = "/api/v2/growth2_0/" + feature.slug;
  const list = root + "/configurations";
  // The REST hook does not expose Idempotency-Key. Use the same authenticated
  // transport, including organization selection and token renewal.
  async function send(
    path: string,
    method: string,
    body?: unknown,
    idempotency?: string,
  ) {
    const headers: Record<string, string> = {};
    if (ssoConnectionId) headers["X-SSO-Connection-ID"] = ssoConnectionId;
    if (idempotency) headers["Idempotency-Key"] = idempotency;
    const response = await fetchRaw(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.status === 409)
      throw new Error(
        "This configuration changed. Refresh before trying again.",
      );
    if (response.status === 403)
      throw new Error("Your role does not allow this action.");
    if (response.status === 429)
      throw new Error("Too many requests. Wait a moment and retry.");
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      throw new Error(
        error?.message ||
          error?.error?.message ||
          "Request failed (" + response.status + ").",
      );
    }
    return response.json();
  }
  const { data, error, mutate, isLoading } = useSWR(
    [orgId, list, offset],
    async () => listing.parse(await send(list + "?offset=" + offset, "GET")),
    { shouldRetryOnError: false },
  );
  async function run(action: () => Promise<string>) {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    setNotice("");
    try {
      const message = await action();
      setNotice(message);
      await mutate();
    } catch (err) {
      setFailure(
        err instanceof Error
          ? err.message
          : "The request failed. Retry after refreshing.",
      );
    } finally {
      setBusy(false);
    }
  }
  function save() {
    return run(async () => {
      let value: unknown;
      try {
        value = JSON.parse(input);
      } catch {
        throw new Error("Enter a valid JSON object.");
      }
      if (pending.current?.input !== input)
        pending.current = { input, key: crypto.randomUUID() };
      const result = await send(list, "POST", value, pending.current.key);
      pending.current = null;
      setInput("");
      setOffset(0);
      return result.idempotentReplay
        ? "The configuration was already saved."
        : "Configuration saved.";
    });
  }
  return (
    <>
      <h2>
        {feature.id} · {feature.title}
      </h2>
      {isLoading && <p role="status">Loading configurations…</p>}
      {error && (
        <p role="alert" className={styles.error}>
          {error.message}{" "}
          <Button
            onClick={() => {
              void mutate();
            }}
          >
            Retry
          </Button>
        </p>
      )}
      {data && (
        <>
          <div className={styles.tools}>
            <span>
              {data.degraded ? "Degraded mode" : "Normal mode"} ·{" "}
              {data.executionAvailable
                ? "Execution installed"
                : "Configuration only"}
            </span>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const state = await send(root + "/degraded-mode", "PUT", {
                    degraded: !data.degraded,
                  });
                  return state.degraded
                    ? "Execution paused."
                    : "Execution resumed.";
                })
              }
            >
              {data.degraded ? "Resume execution" : "Pause execution"}
            </Button>
          </div>
          {data.analysisAvailable && (
            <AnalysisPanel root={root} paused={data.degraded} />
          )}
          <section className={styles.panel}>
            <h2>New configuration</h2>
            <p>
              Saving validates and encrypts your inputs. It does not run the
              experiment. Leave out secrets and personal data.
            </p>
            <label>
              Configuration JSON
              <textarea
                className={styles.editor}
                value={input}
                spellCheck={false}
                disabled={busy}
                onChange={(e) => setInput(e.target.value)}
              />
            </label>
            <div className={styles.tools}>
              <Button
                variant="soft"
                disabled={busy}
                onClick={() => {
                  setInput(
                    JSON.stringify(
                      example,
                      (key, value) => (key === "tenantId" ? orgId : value),
                      2,
                    ),
                  );
                }}
              >
                Load example
              </Button>
              <Button disabled={busy || !input.trim()} onClick={save}>
                Save configuration
              </Button>
            </div>
          </section>
          {failure && (
            <p role="alert" className={styles.error}>
              {failure}
            </p>
          )}
          {notice && <p role="status">{notice}</p>}
          <section className={styles.panel}>
            <div className={styles.tools}>
              <h2>Saved configurations ({data.total})</h2>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  void mutate();
                }}
              >
                Refresh
              </Button>
            </div>
            {!data.records.length && (
              <p>No saved configurations on this page.</p>
            )}
            {data.records.map((row) => {
              const url = list + "/" + row.id;
              const archive = row.status !== "ARCHIVED";
              return (
                <div key={row.id} className={styles.row}>
                  <div className={styles.name}>
                    <strong>{row.name}</strong>
                    <br />
                    <small>
                      {row.status} · v{row.version}
                    </small>
                  </div>
                  <Button
                    disabled={busy}
                    size="sm"
                    variant="soft"
                    onClick={() =>
                      run(async () => {
                        const saved = await send(url, "GET");
                        setInput(JSON.stringify(saved.configuration, null, 2));
                        return "Loaded a copy in the editor.";
                      })
                    }
                  >
                    Copy to editor
                  </Button>
                  <Button
                    disabled={busy}
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      run(async () => {
                        await send(url, "PATCH", {
                          expectedVersion: row.version,
                          status: archive ? "ARCHIVED" : "ACTIVE",
                        });
                        return archive
                          ? "Configuration archived."
                          : "Configuration restored.";
                      })
                    }
                  >
                    {archive ? "Archive" : "Restore"}
                  </Button>
                  <Button
                    disabled={busy}
                    size="sm"
                    color="red"
                    variant="soft"
                    onClick={() => {
                      if (
                        window.confirm(
                          "Delete " + row.name + "? This cannot be undone.",
                        )
                      )
                        void run(async () => {
                          await send(url, "DELETE", {
                            expectedVersion: row.version,
                          });
                          if (data.records.length === 1)
                            setOffset(Math.max(0, offset - 50));
                          return "Configuration deleted.";
                        });
                    }}
                  >
                    Delete
                  </Button>
                </div>
              );
            })}
            {(offset > 0 || data.total > 50) && (
              <div className={styles.tools}>
                <Button
                  disabled={busy || offset === 0}
                  onClick={() => setOffset(offset - 50)}
                >
                  Previous
                </Button>
                <Button
                  disabled={busy || offset + 50 >= data.total}
                  onClick={() => setOffset(offset + 50)}
                >
                  Next
                </Button>
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}

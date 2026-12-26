import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import useSWR from "swr";
import { useAuth } from "@/services/auth";
import Button from "@/ui/Button";
import styles from "./Console.module.scss";

const record = z.object({
  id: z.string(),
  name: z.string(),
  status: z.enum(["ACTIVE", "ARCHIVED"]),
  version: z.number(),
  checksum: z.string(),
  createdAt: z.string(),
});
const report = record.extend({
  algorithm: z.string(),
  sourceDigest: z.string(),
  output: z.record(z.string(), z.unknown()),
});
const history = z.object({
  total: z.number(),
  description: z.string(),
  example: z.record(z.string(), z.unknown()),
  runs: z.array(record),
});
const caption = (k: string) =>
  k.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
const describe = (x: unknown) =>
  typeof x === "object" ? JSON.stringify(x, null, 2) : String(x);
type Item = z.infer<typeof record>;

export default function AnalysisPanel({
  root,
  paused,
}: {
  root: string;
  paused: boolean;
}) {
  const { orgId, fetchRaw, ssoConnectionId } = useAuth();
  const path = root + "/execute";
  const [values, setValues] = useState<Record<string, string>>({});
  const [chosen, setChosen] = useState<z.infer<typeof report> | null>(null);
  const [notice, setNotice] = useState("");
  const [problem, setProblem] = useState("");
  const [working, setWorking] = useState(false);
  const [offset, setOffset] = useState(0);
  const pending = useRef<{ key: string; data: string } | null>(null);
  const operation = useRef<AbortController | null>(null);
  useEffect(() => () => operation.current?.abort(), []);
  async function send(
    endpoint: string,
    method: string,
    body?: string,
    token?: string,
    signal?: AbortSignal,
  ) {
    const headers: Record<string, string> = {};
    if (ssoConnectionId) headers["X-SSO-Connection-ID"] = ssoConnectionId;
    if (token) headers["Idempotency-Key"] = token;
    const res = await fetchRaw(endpoint, { method, headers, body, signal });
    if (res.status === 403)
      throw new Error("Your role cannot run this analysis.");
    if (res.status === 409)
      throw new Error(
        "The analysis changed. Refresh the history before retrying.",
      );
    if (res.status === 429)
      throw new Error("The analysis limit was reached. Wait before retrying.");
    const json = await res.json();
    if (!res.ok)
      throw new Error(
        json.message || "The analysis failed. Check the inputs and retry.",
      );
    return json;
  }
  const { data, error, isLoading, mutate } = useSWR(
    paused ? null : [orgId, path, offset],
    async () => history.parse(await send(path + "?offset=" + offset, "GET")),
    { shouldRetryOnError: false },
  );
  if (paused)
    return <p role="status">Analysis paused. Resume execution to see runs.</p>;
  if (error)
    return (
      <div className={styles.panel} role="alert">
        {error.message}{" "}
        <Button
          onClick={() => {
            void mutate();
          }}
        >
          Retry history
        </Button>
      </div>
    );
  if (isLoading || !data) return <p role="status">Loading analysis…</p>;
  const fields = Object.entries(data.example);
  function load() {
    setValues(Object.fromEntries(fields.map(([k, x]) => [k, describe(x)])));
    setProblem("");
    setNotice(
      "Example loaded. Replace the study inputs before running your own analysis.",
    );
  }
  async function submit(
    action: "POST" | "GET" | "PATCH" | "DELETE",
    item?: Item,
  ) {
    if (operation.current) return;
    if (
      action === "DELETE" &&
      !window.confirm(
        "Delete this saved result? Its usage entry will be retained.",
      )
    )
      return;
    const controller = new AbortController();
    operation.current = controller;
    setWorking(true);
    setNotice("");
    setProblem("");
    try {
      let body: string | undefined;
      if (action === "POST") {
        const entries = fields.map(([k, sample]) => {
          const value = values[k]?.trim();
          if (!value) throw new Error("Enter " + caption(k) + ".");
          if (typeof sample === "string") return [k, value];
          try {
            return [k, JSON.parse(value)];
          } catch {
            throw new Error("Check the value for " + caption(k) + ".");
          }
        });
        body = JSON.stringify(Object.fromEntries(entries));
        if (pending.current?.data !== body)
          pending.current = { key: crypto.randomUUID(), data: body };
        setChosen(null);
      } else if (item && action !== "GET") {
        body = JSON.stringify({
          expectedVersion: item.version,
          status:
            action === "PATCH"
              ? item.status === "ACTIVE"
                ? "ARCHIVED"
                : "ACTIVE"
              : undefined,
        });
      }
      const json = await send(
        path + (item ? "/" + item.id : ""),
        action,
        body,
        action === "POST" ? pending.current?.key : undefined,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (action === "POST") {
        pending.current = null;
        setOffset(0);
      }
      setChosen(action === "DELETE" ? null : report.parse(json.run));
      setNotice(
        action === "DELETE"
          ? "Result deleted."
          : action === "POST"
            ? json.idempotentReplay
              ? "Retrieved the existing result."
              : "Analysis complete."
            : "Result loaded.",
      );
      if (action !== "GET") await mutate();
    } catch (err) {
      if (controller.signal.aborted)
        setNotice(
          "Request cancelled. Refresh history before resubmitting. A completed result can be recovered with the same inputs.",
        );
      else
        setProblem(
          err instanceof Error
            ? err.message
            : "Analysis failed. Retry after refreshing.",
        );
    } finally {
      operation.current = null;
      setWorking(false);
    }
  }
  return (
    <section className={styles.panel} aria-label="Run analysis">
      <h2>Run analysis</h2>
      <p>{data.description}</p>
      <p>
        Each new completed run records one usage unit. Use de-identified inputs.
        Results are encrypted.
      </p>
      <Button onClick={load} disabled={working} variant="outline">
        Load analysis example
      </Button>
      <div className={styles.studyFields}>
        {fields.map(([k, x]) => {
          const props = {
            id: "study-" + k,
            disabled: working,
            value: values[k] ?? "",
            onChange: (
              e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
            ) => {
              setValues({ ...values, [k]: e.target.value });
              setNotice("");
              setProblem("");
            },
          };
          return (
            <label key={k} htmlFor={props.id}>
              {caption(k)}
              {typeof x === "object" ? (
                <>
                  <small> · JSON</small>
                  <textarea {...props} rows={5} spellCheck={false} />
                </>
              ) : k === "method" ? (
                <select
                  id={props.id}
                  disabled={working}
                  value={props.value}
                  onChange={(e) =>
                    setValues({ ...values, [k]: e.target.value })
                  }
                >
                  <option value="">Select method</option>
                  <option value="draft">Team draft</option>
                  <option value="probabilistic">Probabilistic</option>
                </select>
              ) : (
                <input
                  {...props}
                  type={typeof x === "number" ? "number" : "text"}
                  step="any"
                />
              )}
            </label>
          );
        })}
      </div>
      <div className={styles.tools}>
        <Button onClick={() => submit("POST")} disabled={working}>
          Run analysis
        </Button>
        {working && (
          <Button onClick={() => operation.current?.abort()} variant="outline">
            Cancel request
          </Button>
        )}
        <Button
          onClick={() => {
            void mutate();
          }}
          variant="outline"
          disabled={working}
        >
          Refresh history
        </Button>
      </div>
      {working && <p role="status">Processing analysis…</p>}
      {problem && (
        <p role="alert" className={styles.error}>
          {problem}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {chosen && (
        <section aria-label="Analysis result">
          <h3>{chosen.name}</h3>
          <small>
            {chosen.algorithm} · {chosen.status} · v{chosen.version}
          </small>
          <dl className={styles.results}>
            {Object.entries(chosen.output).map(([k, x]) => (
              <div key={k}>
                <dt>{caption(k)}</dt>
                <dd>{x === null ? "Unavailable" : describe(x)}</dd>
              </div>
            ))}
          </dl>
          <details>
            <summary>Provenance</summary>
            <code>
              Input {chosen.sourceDigest}
              <br />
              Revision {chosen.checksum}
            </code>
          </details>
        </section>
      )}
      <h3>Analysis history</h3>
      {!data.runs.length && <p>No saved analyses on this page.</p>}
      {data.runs.map((r) => (
        <div className={styles.row} key={r.id}>
          <strong>{r.name}</strong>
          <small>
            {new Date(r.createdAt).toLocaleString()} · {r.status} · v{r.version}
          </small>
          <Button
            variant="outline"
            disabled={working}
            onClick={() => submit("GET", r)}
          >
            View result
          </Button>
          <Button
            variant="outline"
            disabled={working}
            onClick={() => submit("PATCH", r)}
          >
            {r.status === "ACTIVE" ? "Archive result" : "Restore result"}
          </Button>
          <Button
            variant="outline"
            disabled={working}
            onClick={() => submit("DELETE", r)}
          >
            Delete result
          </Button>
        </div>
      ))}
      {offset > 0 && (
        <Button disabled={working} onClick={() => setOffset(offset - 20)}>
          Newer results
        </Button>
      )}
      {offset + 20 < data.total && (
        <Button disabled={working} onClick={() => setOffset(offset + 20)}>
          Older results
        </Button>
      )}
    </section>
  );
}

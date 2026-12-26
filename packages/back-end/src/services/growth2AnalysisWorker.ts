import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
  GROWTH2_LIBRARY_PATH,
  GROWTH2_WORKER_PATH,
} from "back-end/src/util/secrets";
import { Growth2DomainError } from "./growth2ProdRuntime";

const response = z.union([
  z.object({ result: z.record(z.string(), z.unknown()) }).strict(),
  z.object({ invalid: z.string().min(1).max(240) }).strict(),
]);
let active = 0;
const unavailable = () =>
  new Growth2DomainError(
    503,
    "ANALYSIS_UNAVAILABLE",
    "The analysis worker is unavailable. Retry the same request.",
  );

// Only the registered feature ID selects code. Never put customer data in argv,
// a shell command, a temporary file, stderr or the environment.
export async function runAnalysis(
  id: string,
  input: unknown,
  signal: AbortSignal,
) {
  if (!/^R16-F[0-9]{2}$/.test(id)) throw unavailable();
  if (signal.aborted)
    throw new Growth2DomainError(409, "CANCELLED", "Analysis cancelled.");
  if (active >= 4)
    throw new Growth2DomainError(
      429,
      "ANALYSIS_CAPACITY",
      "All analysis workers are busy. Try again.",
    );
  const name = "f" + id.slice(-2);
  const file = path.resolve(
    __dirname,
    "../../../stats/gbstats/growth2",
    "runner.py",
  );
  const argv = existsSync(file)
    ? ["-I", "-B", file, name]
    : ["-I", "-B", "-m", "gbstats.growth2.runner", name];
  active++;
  try {
    const text = await new Promise<string>((resolve, reject) => {
      const worker = execFile(
        "python3",
        argv,
        {
          timeout: 15000,
          killSignal: "SIGKILL",
          maxBuffer: 1048576,
          signal,
          encoding: "utf8",
          env: {
            PATH: GROWTH2_WORKER_PATH,
            LD_LIBRARY_PATH: GROWTH2_LIBRARY_PATH,
          },
        },
        (error, stdout) => {
          if (error) reject(unavailable());
          else resolve(stdout);
        },
      );
      worker.stdin?.on("error", () => reject(unavailable()));
      worker.stdin?.end(JSON.stringify(input));
    });
    const parsed = response.parse(JSON.parse(text));
    if ("invalid" in parsed)
      throw new Growth2DomainError(400, "INVALID_STUDY", parsed.invalid);
    return parsed.result;
  } catch (error) {
    if (signal.aborted)
      throw new Growth2DomainError(409, "CANCELLED", "Analysis cancelled.");
    if (error instanceof Growth2DomainError) throw error;
    throw unavailable();
  } finally {
    active--;
  }
}

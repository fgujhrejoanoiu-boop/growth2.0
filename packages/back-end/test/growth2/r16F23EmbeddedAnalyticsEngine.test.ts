import { createHash, createHmac } from "node:crypto";
import {
  DEFAULT_EMBED_TTL_SECONDS,
  DEGRADED_EMBED_TTL_SECONDS,
  MAX_EMBED_TTL_SECONDS,
  MIN_EMBED_TTL_SECONDS,
  mintEmbeddedDashboardToken,
  verifyEmbeddedDashboardToken,
} from "../../src/services/growth2/r16F23EmbeddedAnalyticsEngine";

const TEST_SIGNING_SECRET = "test-runtime-signing-secret-r16-f23";
const BASE_NOW = 1_760_000_000;

describe("r16F23EmbeddedAnalyticsEngine", () => {
  it("mints and verifies a valid short-lived embed JWT with enforced tenant RLS filter", () => {
    const result = mintEmbeddedDashboardToken(
      {
        tenantId: "tenant_acme",
        dashboardId: "dash_exec_01",
        viewerId: "user_42",
        nowEpochSec: BASE_NOW,
        rlsFilters: {
          region: "apac",
          tenant_id: "tenant_spoofed",
        },
      },
      TEST_SIGNING_SECRET,
    );

    expect(result.token.split(".")).toHaveLength(3);
    expect(result.ttlSeconds).toBe(DEFAULT_EMBED_TTL_SECONDS);
    expect(result.liveQueryAllowed).toBe(true);
    expect(result.degradedFallback).toBe(false);
    expect(result.enforcedRlsFilters).toEqual({
      region: "apac",
      tenant_id: "tenant_acme",
    });

    const verified = verifyEmbeddedDashboardToken(
      result.token,
      TEST_SIGNING_SECRET,
      BASE_NOW + 10,
    );

    expect(verified).toEqual({
      sub: "user_42",
      tenantId: "tenant_acme",
      dashboardId: "dash_exec_01",
      viewerId: "user_42",
      iat: BASE_NOW,
      exp: BASE_NOW + DEFAULT_EMBED_TTL_SECONDS,
      rlsFilters: {
        region: "apac",
        tenant_id: "tenant_acme",
      },
      liveQueryAllowed: true,
      degradedFallback: false,
    });
  });

  it("clamps TTL to [60, 900]", () => {
    const tooShort = mintEmbeddedDashboardToken(
      {
        tenantId: "tenant_acme",
        dashboardId: "dash_01",
        viewerId: "user_1",
        ttlSeconds: 10,
        nowEpochSec: BASE_NOW,
        rlsFilters: {},
      },
      TEST_SIGNING_SECRET,
    );
    expect(tooShort.ttlSeconds).toBe(MIN_EMBED_TTL_SECONDS);
    expect(tooShort.claims.exp).toBe(BASE_NOW + MIN_EMBED_TTL_SECONDS);

    const tooLong = mintEmbeddedDashboardToken(
      {
        tenantId: "tenant_acme",
        dashboardId: "dash_01",
        viewerId: "user_1",
        ttlSeconds: 5_000,
        nowEpochSec: BASE_NOW,
        rlsFilters: {},
      },
      TEST_SIGNING_SECRET,
    );
    expect(tooLong.ttlSeconds).toBe(MAX_EMBED_TTL_SECONDS);
    expect(tooLong.claims.exp).toBe(BASE_NOW + MAX_EMBED_TTL_SECONDS);
  });

  it("throws INVALID_EMBED_TOKEN on tampered token, wrong secret, or malformed JWT", () => {
    const result = mintEmbeddedDashboardToken(
      {
        tenantId: "tenant_acme",
        dashboardId: "dash_01",
        viewerId: "user_1",
        nowEpochSec: BASE_NOW,
        rlsFilters: { team: "growth" },
      },
      TEST_SIGNING_SECRET,
    );

    const [header, payload, signature] = result.token.split(".");
    const tamperedPayload = Buffer.from(
      JSON.stringify({ ...result.claims, tenantId: "tenant_evil" }),
      "utf8",
    ).toString("base64url");
    const tamperedToken = `${header}.${tamperedPayload}.${signature}`;

    expect(() =>
      verifyEmbeddedDashboardToken(
        tamperedToken,
        TEST_SIGNING_SECRET,
        BASE_NOW,
      ),
    ).toThrow("INVALID_EMBED_TOKEN");

    expect(() =>
      verifyEmbeddedDashboardToken(result.token, "wrong-secret", BASE_NOW),
    ).toThrow("INVALID_EMBED_TOKEN");

    expect(() =>
      verifyEmbeddedDashboardToken(
        `${header}.${payload}`,
        TEST_SIGNING_SECRET,
        BASE_NOW,
      ),
    ).toThrow("INVALID_EMBED_TOKEN");
  });

  it("throws EXPIRED_EMBED_TOKEN when exp <= nowEpochSec", () => {
    const result = mintEmbeddedDashboardToken(
      {
        tenantId: "tenant_acme",
        dashboardId: "dash_01",
        viewerId: "user_1",
        ttlSeconds: 120,
        nowEpochSec: BASE_NOW,
        rlsFilters: {},
      },
      TEST_SIGNING_SECRET,
    );

    expect(() =>
      verifyEmbeddedDashboardToken(
        result.token,
        TEST_SIGNING_SECRET,
        BASE_NOW + 120,
      ),
    ).toThrow("EXPIRED_EMBED_TOKEN");

    expect(() =>
      verifyEmbeddedDashboardToken(
        result.token,
        TEST_SIGNING_SECRET,
        BASE_NOW + 121,
      ),
    ).toThrow("EXPIRED_EMBED_TOKEN");
  });

  it("forces 60s TTL and disables liveQueryAllowed in degraded mode", () => {
    const result = mintEmbeddedDashboardToken(
      {
        tenantId: "tenant_acme",
        dashboardId: "dash_exec_02",
        viewerId: "user_99",
        ttlSeconds: 600,
        nowEpochSec: BASE_NOW,
        rlsFilters: { env: "prod" },
      },
      TEST_SIGNING_SECRET,
      true,
    );

    expect(result.ttlSeconds).toBe(DEGRADED_EMBED_TTL_SECONDS);
    expect(result.claims.exp).toBe(BASE_NOW + DEGRADED_EMBED_TTL_SECONDS);
    expect(result.liveQueryAllowed).toBe(false);
    expect(result.degradedFallback).toBe(true);
    expect(result.claims.liveQueryAllowed).toBe(false);
    expect(result.claims.degradedFallback).toBe(true);

    const verified = verifyEmbeddedDashboardToken(
      result.token,
      TEST_SIGNING_SECRET,
      BASE_NOW + 30,
    );
    expect(verified.liveQueryAllowed).toBe(false);
    expect(verified.degradedFallback).toBe(true);
  });

  it("computes SHA-256 auditChecksum and HMAC-SHA256 embedSignature", () => {
    const result = mintEmbeddedDashboardToken(
      {
        tenantId: "tenant_acme",
        dashboardId: "dash_exec_03",
        viewerId: "user_7",
        ttlSeconds: 300,
        nowEpochSec: BASE_NOW,
        rlsFilters: { region: "eu" },
      },
      TEST_SIGNING_SECRET,
    );

    const expectedChecksum = createHash("sha256")
      .update(
        JSON.stringify({
          token: result.token,
          claims: result.claims,
          liveQueryAllowed: result.liveQueryAllowed,
          degradedFallback: result.degradedFallback,
        }),
        "utf8",
      )
      .digest("hex");

    const expectedSignature = createHmac("sha256", TEST_SIGNING_SECRET)
      .update(`${result.token}:${expectedChecksum}`, "utf8")
      .digest("hex");

    expect(result.auditChecksum).toBe(expectedChecksum);
    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(result.embedSignature).toBe(expectedSignature);
    expect(result.embedSignature).toMatch(/^[a-f0-9]{64}$/);
  });
});

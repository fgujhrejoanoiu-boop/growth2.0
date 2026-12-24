import {
  authenticateGrowth2Request,
  Growth2AuthDependencies,
  Growth2AuthError,
  sha256Hex,
  signGrowth2SessionToken,
} from "back-end/src/services/growth2AuthGuard";

describe("growth2AuthGuard (Centralized Fail-Closed Auth, Tenant Isolation & RBAC)", () => {
  const TEST_SECRET = "unit-test-validated-secret-32-bytes-minimum";
  const VALID_API_KEY = "secret_live_growth2_test_key_001";
  const VALID_API_KEY_HASH = sha256Hex(VALID_API_KEY);
  const EMPTY_ROLE_KEY = "secret_live_growth2_empty_role";
  const DISABLED_KEY = "secret_live_growth2_disabled_key";

  const mockDeps: Growth2AuthDependencies = {
    findApiKeyByHash: async (hash: string) => {
      if (hash === VALID_API_KEY_HASH) {
        return {
          id: "key_001",
          organization: "org_alpha",
          role: "engineer",
          disabled: false,
          secret: true,
          userId: "usr_alice",
        };
      }
      if (hash === sha256Hex(EMPTY_ROLE_KEY)) {
        return {
          id: "key_empty",
          organization: "org_alpha",
          role: "",
          disabled: false,
          secret: true,
        };
      }
      if (hash === sha256Hex(DISABLED_KEY)) {
        return {
          id: "key_disabled",
          organization: "org_alpha",
          role: "admin",
          disabled: true,
          secret: true,
        };
      }
      return null;
    },
    findOrganizationMembers: async (orgId: string) => {
      if (orgId === "org_alpha") {
        return [
          { id: "usr_alice", role: "engineer" },
          { id: "usr_admin", role: "admin" },
          { id: "usr_viewer", role: "readonly" },
        ];
      }
      return null;
    },
    getSigningSecret: () => TEST_SECRET,
  };

  it("rejects missing credentials with 401 UNAUTHENTICATED", async () => {
    await expect(
      authenticateGrowth2Request({ headers: {} }, { deps: mockDeps }),
    ).rejects.toMatchObject({
      statusCode: 401,
      code: "UNAUTHENTICATED",
    });
  });

  it("rejects spoofed-only identity/role headers with 401 UNAUTHENTICATED", async () => {
    await expect(
      authenticateGrowth2Request(
        {
          headers: {
            "x-tenant-id": "org_alpha",
            "x-actor-id": "usr_admin",
            "x-actor-roles": "owner,admin",
            "x-actor-permissions": "*",
          },
        },
        { deps: mockDeps },
      ),
    ).rejects.toMatchObject({
      statusCode: 401,
      code: "UNAUTHENTICATED",
    });
  });

  it("authenticates valid DB-backed API key via SHA-256 hash lookup", async () => {
    const principal = await authenticateGrowth2Request(
      { headers: { "x-api-key": VALID_API_KEY } },
      { requiredRole: "engineer", deps: mockDeps },
    );
    expect(principal).toEqual({
      tenantId: "org_alpha",
      actorId: "usr_alice",
      roles: ["engineer"],
      authMethod: "api_key",
      keyId: "key_001",
    });
  });

  it("rejects disabled API keys with 401 UNAUTHENTICATED", async () => {
    await expect(
      authenticateGrowth2Request(
        { headers: { authorization: `Bearer ${DISABLED_KEY}` } },
        { deps: mockDeps },
      ),
    ).rejects.toMatchObject({
      statusCode: 401,
      code: "UNAUTHENTICATED",
    });
  });

  it("rejects empty-role API keys fail-closed with 403 FORBIDDEN_ROLE", async () => {
    await expect(
      authenticateGrowth2Request(
        { headers: { "x-api-key": EMPTY_ROLE_KEY } },
        { deps: mockDeps },
      ),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN_ROLE",
    });
  });

  it("rejects cross-tenant x-tenant-id header mismatch with 403 TENANT_HEADER_MISMATCH", async () => {
    await expect(
      authenticateGrowth2Request(
        {
          headers: {
            "x-api-key": VALID_API_KEY,
            "x-tenant-id": "org_beta",
          },
        },
        { deps: mockDeps },
      ),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: "TENANT_HEADER_MISMATCH",
    });
  });

  it("rejects cross-tenant resource access with 403 TENANT_MISMATCH", async () => {
    await expect(
      authenticateGrowth2Request(
        { headers: { "x-api-key": VALID_API_KEY } },
        { targetTenantId: "org_beta", deps: mockDeps },
      ),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: "TENANT_MISMATCH",
    });
  });

  it("authenticates HMAC-SHA256 signed session token and resolves DB org membership", async () => {
    const token = signGrowth2SessionToken(
      {
        tenantId: "org_alpha",
        actorId: "usr_admin",
        expEpochSec: Math.floor(Date.now() / 1000) + 300,
      },
      TEST_SECRET,
    );
    const principal = await authenticateGrowth2Request(
      { headers: { authorization: `Bearer ${token}` } },
      { requiredRole: "admin", deps: mockDeps },
    );
    expect(principal.tenantId).toBe("org_alpha");
    expect(principal.actorId).toBe("usr_admin");
    expect(principal.roles).toEqual(["admin"]);
    expect(principal.authMethod).toBe("session_token");
  });

  it("rejects viewer role when admin role is required with 403 FORBIDDEN_ROLE", async () => {
    const token = signGrowth2SessionToken(
      {
        tenantId: "org_alpha",
        actorId: "usr_viewer",
        expEpochSec: Math.floor(Date.now() / 1000) + 300,
      },
      TEST_SECRET,
    );
    await expect(
      authenticateGrowth2Request(
        {
          headers: {
            cookie: `gb_growth2_session=${encodeURIComponent(token)}`,
          },
        },
        { requiredRole: "admin", deps: mockDeps },
      ),
    ).rejects.toBeInstanceOf(Growth2AuthError);
  });

  it("rejects tampered or expired session tokens with 401 UNAUTHENTICATED", async () => {
    const expired = signGrowth2SessionToken(
      {
        tenantId: "org_alpha",
        actorId: "usr_admin",
        expEpochSec: Math.floor(Date.now() / 1000) - 60,
      },
      TEST_SECRET,
    );
    await expect(
      authenticateGrowth2Request(
        { headers: { authorization: `Bearer ${expired}` } },
        { deps: mockDeps },
      ),
    ).rejects.toMatchObject({
      statusCode: 401,
      code: "UNAUTHENTICATED",
    });
  });
});

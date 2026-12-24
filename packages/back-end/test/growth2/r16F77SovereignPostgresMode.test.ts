import {
  evaluateSovereignPostgresMode,
  type SovereignPostgresInput,
} from "back-end/src/services/growth2/r16F77SovereignPostgresModeEngine";
import { Growth2DomainError } from "back-end/src/services/growth2ProdRuntime";

const SAMPLE_DIGEST_A =
  "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";
const SAMPLE_DIGEST_B =
  "f0e1d2c3b4a5968778695a4b3c2d1e0ff0e1d2c3b4a5968778695a4b3c2d1e0f";

function makeBaseInput(
  overrides: Partial<SovereignPostgresInput> = {},
): SovereignPostgresInput {
  return {
    tenantId: "tenant_eu_01",
    deploymentName: "eu-sovereign-pg-prod",
    adapterEngine: "prisma",
    rlsEnabled: true,
    mongoDisabled: true,
    samples: [
      {
        collectionName: "experiments",
        mongoRowCount: 1200,
        postgresRowCount: 1200,
        mongoDigestHex: SAMPLE_DIGEST_A,
        postgresDigestHex: SAMPLE_DIGEST_A,
      },
      {
        collectionName: "features",
        mongoRowCount: 350,
        postgresRowCount: 350,
        mongoDigestHex: SAMPLE_DIGEST_B,
        postgresDigestHex: SAMPLE_DIGEST_B,
      },
    ],
    ...overrides,
  };
}

describe("evaluateSovereignPostgresMode (R16-F77)", () => {
  it("returns CUTOVER_READY and zeroMongoReady=true when parity is 100%, RLS is enabled, and mongo is disabled", () => {
    const result = evaluateSovereignPostgresMode(makeBaseInput());

    expect(result.deploymentName).toBe("eu-sovereign-pg-prod");
    expect(result.adapterEngine).toBe("prisma");
    expect(result.rlsEnforced).toBe(true);
    expect(result.zeroMongoReady).toBe(true);
    expect(result.overallParityPct).toBe(100);
    expect(result.mismatchedCollections).toEqual([]);
    expect(result.cutoverDecision).toBe("CUTOVER_READY");
    expect(result.collectionReports).toHaveLength(2);
    expect(result.collectionReports[0]).toEqual({
      collectionName: "experiments",
      mongoRowCount: 1200,
      postgresRowCount: 1200,
      digestMatch: true,
      parityPct: 100,
    });
  });

  it("returns CUTOVER_READY with zeroMongoReady=false when mongo is still enabled", () => {
    const result = evaluateSovereignPostgresMode(
      makeBaseInput({ mongoDisabled: false, adapterEngine: "drizzle" }),
    );

    expect(result.adapterEngine).toBe("drizzle");
    expect(result.cutoverDecision).toBe("CUTOVER_READY");
    expect(result.zeroMongoReady).toBe(false);
  });

  it("returns DUAL_READ_HOLD and populates mismatchedCollections on digest mismatch or row-count drift", () => {
    const result = evaluateSovereignPostgresMode(
      makeBaseInput({
        samples: [
          {
            collectionName: "experiments",
            mongoRowCount: 100,
            postgresRowCount: 80,
            mongoDigestHex: SAMPLE_DIGEST_A,
            postgresDigestHex: SAMPLE_DIGEST_A,
          },
          {
            collectionName: "features",
            mongoRowCount: 50,
            postgresRowCount: 50,
            mongoDigestHex: SAMPLE_DIGEST_A,
            postgresDigestHex: SAMPLE_DIGEST_B,
          },
          {
            collectionName: "segments",
            mongoRowCount: 10,
            postgresRowCount: 10,
            mongoDigestHex: SAMPLE_DIGEST_A,
            postgresDigestHex: "abcd",
          },
        ],
      }),
    );

    expect(result.cutoverDecision).toBe("DUAL_READ_HOLD");
    expect(result.zeroMongoReady).toBe(false);
    expect(result.mismatchedCollections).toEqual([
      "experiments",
      "features",
      "segments",
    ]);
    expect(result.collectionReports[0].parityPct).toBe(80);
    expect(result.collectionReports[1].parityPct).toBe(50);
    expect(result.collectionReports[2].digestMatch).toBe(false);
    expect(result.overallParityPct).toBe(60);
  });

  it("returns BLOCKED_RLS_DISABLED when rlsEnabled is false even with 100% parity", () => {
    const result = evaluateSovereignPostgresMode(
      makeBaseInput({ rlsEnabled: false, mongoDisabled: true }),
    );

    expect(result.cutoverDecision).toBe("BLOCKED_RLS_DISABLED");
    expect(result.rlsEnforced).toBe(false);
    expect(result.zeroMongoReady).toBe(false);
    expect(result.overallParityPct).toBe(100);
    expect(result.mismatchedCollections).toEqual([]);
  });

  it("throws Growth2DomainError(400) for empty samples", () => {
    try {
      evaluateSovereignPostgresMode(makeBaseInput({ samples: [] }));
      throw new Error("Expected Growth2DomainError to be thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(Growth2DomainError);
      expect((err as Growth2DomainError).statusCode).toBe(400);
    }
  });

  it("throws Growth2DomainError(400) for negative row counts", () => {
    try {
      evaluateSovereignPostgresMode(
        makeBaseInput({
          samples: [
            {
              collectionName: "experiments",
              mongoRowCount: -1,
              postgresRowCount: 0,
              mongoDigestHex: SAMPLE_DIGEST_A,
              postgresDigestHex: SAMPLE_DIGEST_A,
            },
          ],
        }),
      );
      throw new Error("Expected Growth2DomainError to be thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(Growth2DomainError);
      expect((err as Growth2DomainError).statusCode).toBe(400);
    }
  });

  it("produces a deterministic 64-char hex verificationHash and sanitizes RLS policy statement", () => {
    const input = makeBaseInput({
      tenantId: "tenant' ; DROP TABLE users;--",
    });

    const first = evaluateSovereignPostgresMode(input);
    const second = evaluateSovereignPostgresMode(input);

    expect(first.rlsPolicyStatement).toBe(
      "SET LOCAL app.current_tenant_id = 'tenant  DROP TABLE users--';",
    );
    expect(first.verificationHash).toMatch(/^[a-f0-9]{64}$/);
    expect(first.verificationHash).toBe(second.verificationHash);
  });
});

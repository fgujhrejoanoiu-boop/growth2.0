import {
  computeCupedAdjustment,
  reconcileCupedDelta,
  type CupedDeltaState,
  type CupedObservation,
} from "back-end/src/services/growth2/r16F03CupedEngine";

describe("r16F03CupedEngine", () => {
  const correlatedObservations: readonly CupedObservation[] = [
    { id: "u1", postMetric: 12, preCovariate: 5 },
    { id: "u2", postMetric: 22, preCovariate: 10 },
    { id: "u3", postMetric: 32, preCovariate: 15 },
    { id: "u4", postMetric: 42, preCovariate: 20 },
  ];

  it("computes exact OLS theta and ~100% variance reduction on linearly correlated covariates", () => {
    const result = computeCupedAdjustment({
      experimentId: "exp-ols-1",
      observations: correlatedObservations,
    });

    expect(result.experimentId).toBe("exp-ols-1");
    expect(result.sampleSize).toBe(4);
    expect(result.meanX).toBeCloseTo(12.5, 10);
    expect(result.meanY).toBeCloseTo(27, 10);
    expect(result.theta).toBeCloseTo(2, 10);
    expect(result.fallbackApplied).toBe(false);
    expect(result.adjustedVariance).toBeCloseTo(0, 10);
    expect(result.varianceReductionPct).toBeCloseTo(100, 10);
    expect(result.adjustedValues).toHaveLength(4);
    for (const val of result.adjustedValues) {
      expect(val).toBeCloseTo(result.meanY, 10);
    }
    expect(result.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
  });

  it("applies ridge regularization damping to theta when ridgeLambda > 0", () => {
    const olsResult = computeCupedAdjustment({
      experimentId: "exp-ridge-1",
      observations: correlatedObservations,
      ridgeLambda: 0,
    });
    const ridgeLambda = 10;
    const ridgeResult = computeCupedAdjustment({
      experimentId: "exp-ridge-1",
      observations: correlatedObservations,
      ridgeLambda,
    });

    const expectedTheta =
      olsResult.covarianceYX / (olsResult.varianceX + ridgeLambda);

    expect(ridgeResult.ridgeLambda).toBe(ridgeLambda);
    expect(ridgeResult.theta).toBeCloseTo(expectedTheta, 10);
    expect(Math.abs(ridgeResult.theta)).toBeLessThan(Math.abs(olsResult.theta));
    expect(ridgeResult.adjustedVariance).toBeGreaterThan(
      olsResult.adjustedVariance,
    );
    expect(ridgeResult.varianceReductionPct).toBeGreaterThan(0);
    expect(ridgeResult.varianceReductionPct).toBeLessThan(100);
    expect(ridgeResult.auditChecksum).not.toBe(olsResult.auditChecksum);
  });

  it("handles zero-variance covariate safely without NaN or Infinity", () => {
    const constantCovariateObs: readonly CupedObservation[] = [
      { id: "c1", postMetric: 10, preCovariate: 7 },
      { id: "c2", postMetric: 20, preCovariate: 7 },
      { id: "c3", postMetric: 30, preCovariate: 7 },
    ];

    const result = computeCupedAdjustment({
      experimentId: "exp-zero-var",
      observations: constantCovariateObs,
    });

    expect(result.varianceX).toBe(0);
    expect(result.theta).toBe(0);
    expect(Number.isFinite(result.theta)).toBe(true);
    expect(Number.isFinite(result.adjustedVariance)).toBe(true);
    expect(Number.isFinite(result.varianceReductionPct)).toBe(true);
    expect(result.adjustedVariance).toBeCloseTo(result.rawVariance, 10);
    expect(result.varianceReductionPct).toBe(0);
    expect(result.fallbackApplied).toBe(false);
  });

  it("throws INSUFFICIENT_OBSERVATIONS when fewer than 2 observations are provided", () => {
    expect(() =>
      computeCupedAdjustment({
        experimentId: "exp-empty",
        observations: [],
      }),
    ).toThrow("INSUFFICIENT_OBSERVATIONS");

    expect(() =>
      computeCupedAdjustment({
        experimentId: "exp-single",
        observations: [{ id: "only-one", postMetric: 5, preCovariate: 3 }],
      }),
    ).toThrow("INSUFFICIENT_OBSERVATIONS");
  });

  it("rejects negative ridgeLambda and non-finite observation inputs", () => {
    expect(() =>
      computeCupedAdjustment({
        experimentId: "exp-bad-lambda",
        observations: correlatedObservations,
        ridgeLambda: -1,
      }),
    ).toThrow("INVALID_RIDGE_LAMBDA");

    expect(() =>
      computeCupedAdjustment({
        experimentId: "exp-nan-obs",
        observations: [
          { id: "b1", postMetric: Number.NaN, preCovariate: 1 },
          { id: "b2", postMetric: 2, preCovariate: 2 },
        ],
      }),
    ).toThrow("INVALID_OBSERVATION");
  });

  it("falls back deterministically to raw estimator in [SES-2] degraded mode", () => {
    const normalResult = computeCupedAdjustment({
      experimentId: "exp-ses2",
      observations: correlatedObservations,
    });
    const degradedResult = computeCupedAdjustment(
      {
        experimentId: "exp-ses2",
        observations: correlatedObservations,
      },
      true,
    );

    expect(degradedResult.fallbackApplied).toBe(true);
    expect(degradedResult.theta).toBe(0);
    expect(degradedResult.varianceReductionPct).toBe(0);
    expect(degradedResult.rawVariance).toBeCloseTo(
      normalResult.rawVariance,
      10,
    );
    expect(degradedResult.adjustedVariance).toBeCloseTo(
      degradedResult.rawVariance,
      10,
    );
    expect(degradedResult.adjustedValues).toEqual(
      correlatedObservations.map((o) => o.postMetric),
    );
    expect(degradedResult.auditChecksum).not.toBe(normalResult.auditChecksum);
  });

  it("reconciles causally ordered deltas as happens_before and happens_after", () => {
    const older: CupedDeltaState = {
      replicaId: "node-a",
      lamport: 3,
      vectorClock: { "node-a": 2, "node-b": 1 },
      observationCount: 100,
      theta: 0.45,
      meanY: 12.1,
      meanX: 10.0,
      rawVariance: 4.5,
      adjustedVariance: 3.1,
    };

    const newer: CupedDeltaState = {
      replicaId: "node-b",
      lamport: 5,
      vectorClock: { "node-a": 2, "node-b": 3 },
      observationCount: 150,
      theta: 0.52,
      meanY: 12.4,
      meanX: 10.2,
      rawVariance: 4.2,
      adjustedVariance: 2.7,
    };

    const forward = reconcileCupedDelta(older, newer);
    expect(forward.relation).toBe("happens_before");
    expect(forward.winnerReplicaId).toBe("node-b");
    expect(forward.tieBreakerApplied).toBe(false);
    expect(forward.merged.theta).toBe(newer.theta);
    expect(forward.merged.vectorClock).toEqual({ "node-a": 2, "node-b": 3 });
    expect(forward.auditChecksum).toMatch(/^[a-f0-9]{64}$/);

    const backward = reconcileCupedDelta(newer, older);
    expect(backward.relation).toBe("happens_after");
    expect(backward.winnerReplicaId).toBe("node-b");
    expect(backward.tieBreakerApplied).toBe(false);
    expect(backward.merged.theta).toBe(newer.theta);
  });

  it("merges concurrent deltas deterministically and commutatively using SHA-256 tie-breaking", () => {
    const stateA: CupedDeltaState = {
      replicaId: "node-a",
      lamport: 7,
      vectorClock: { "node-a": 4, "node-b": 2 },
      observationCount: 200,
      theta: 0.61,
      meanY: 15.0,
      meanX: 11.0,
      rawVariance: 5.0,
      adjustedVariance: 2.8,
    };

    const stateB: CupedDeltaState = {
      replicaId: "node-b",
      lamport: 7,
      vectorClock: { "node-a": 3, "node-b": 3 },
      observationCount: 205,
      theta: 0.58,
      meanY: 14.8,
      meanX: 10.9,
      rawVariance: 4.9,
      adjustedVariance: 2.9,
    };

    const ab = reconcileCupedDelta(stateA, stateB);
    const ba = reconcileCupedDelta(stateB, stateA);

    expect(ab.relation).toBe("concurrent_merged");
    expect(ba.relation).toBe("concurrent_merged");
    expect(ab.tieBreakerApplied).toBe(true);
    expect(ba.tieBreakerApplied).toBe(true);
    expect(ab.winnerReplicaId).toBe(ba.winnerReplicaId);
    expect(ab.merged).toEqual(ba.merged);
    expect(ab.merged.lamport).toBe(8);
    expect(ab.merged.vectorClock).toEqual({ "node-a": 4, "node-b": 3 });
    expect(ab.auditChecksum).toBe(ba.auditChecksum);
  });

  it("prefers higher Lamport timestamp on concurrent vector clocks before falling back to SHA-256 tie-break", () => {
    const lowerLamport: CupedDeltaState = {
      replicaId: "node-a",
      lamport: 4,
      vectorClock: { "node-a": 3, "node-b": 1 },
      observationCount: 120,
      theta: 0.3,
      meanY: 10.0,
      meanX: 8.0,
      rawVariance: 3.5,
      adjustedVariance: 2.9,
    };

    const higherLamport: CupedDeltaState = {
      replicaId: "node-b",
      lamport: 9,
      vectorClock: { "node-a": 2, "node-b": 4 },
      observationCount: 130,
      theta: 0.48,
      meanY: 10.4,
      meanX: 8.2,
      rawVariance: 3.4,
      adjustedVariance: 2.4,
    };

    const result = reconcileCupedDelta(lowerLamport, higherLamport);
    expect(result.relation).toBe("concurrent_merged");
    expect(result.winnerReplicaId).toBe("node-b");
    expect(result.tieBreakerApplied).toBe(false);
    expect(result.merged.lamport).toBe(10);
    expect(result.merged.vectorClock).toEqual({ "node-a": 3, "node-b": 4 });
  });
});

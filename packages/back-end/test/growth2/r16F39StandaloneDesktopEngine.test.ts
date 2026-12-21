import { createHash, createHmac } from "node:crypto";
import {
  planDesktopReleaseManifest,
  StandaloneDesktopInput,
} from "../../src/services/growth2/r16F39StandaloneDesktopEngine";

const VALID_SHA256_DARWIN = "a".repeat(64);
const VALID_SHA256_WIN = "b".repeat(64);
const VALID_SHA256_LINUX = "c".repeat(64);
const TEST_SECRET = "desktop-release-signing-key-unit-test";

function buildValidInput(
  overrides: Partial<StandaloneDesktopInput> = {},
): StandaloneDesktopInput {
  return {
    tenantId: "org_desktop_123",
    appVersion: "2.4.1",
    isThinWebWrapper: false,
    localStorageEngine: "sqlite_encrypted",
    targets: [
      { platform: "win32-x64", sha256: VALID_SHA256_WIN },
      { platform: "darwin-arm64", sha256: VALID_SHA256_DARWIN.toUpperCase() },
      { platform: "linux-x64", sha256: VALID_SHA256_LINUX },
    ],
    ...overrides,
  };
}

describe("r16F39StandaloneDesktopEngine", () => {
  it("produces a valid native offline-first desktop release manifest with sorted targets", () => {
    const output = planDesktopReleaseManifest(buildValidInput(), TEST_SECRET);

    expect(output.tenantId).toBe("org_desktop_123");
    expect(output.appVersion).toBe("2.4.1");
    expect(output.localStorageEngine).toBe("sqlite_encrypted");
    expect(output.runtimeMode).toBe("native_offline_first");
    expect(output.autoUpdateEnabled).toBe(true);
    expect(output.degradedFallback).toBe(false);
    expect(output.targets).toEqual([
      { platform: "darwin-arm64", sha256: VALID_SHA256_DARWIN },
      { platform: "linux-x64", sha256: VALID_SHA256_LINUX },
      { platform: "win32-x64", sha256: VALID_SHA256_WIN },
    ]);
    expect(output.auditChecksum).toMatch(/^[a-f0-9]{64}$/);
    expect(output.desktopSignature).toMatch(/^[a-f0-9]{64}$/);
  });

  it("throws when isThinWebWrapper is true", () => {
    expect(() =>
      planDesktopReleaseManifest(
        buildValidInput({ isThinWebWrapper: true }),
        TEST_SECRET,
      ),
    ).toThrow("Invalid desktop architecture");
  });

  it("throws when appVersion is not valid semver", () => {
    expect(() =>
      planDesktopReleaseManifest(
        buildValidInput({ appVersion: "v2.4" }),
        TEST_SECRET,
      ),
    ).toThrow("Invalid appVersion");
  });

  it("throws when a target sha256 checksum is invalid", () => {
    expect(() =>
      planDesktopReleaseManifest(
        buildValidInput({
          targets: [{ platform: "darwin-arm64", sha256: "not-a-sha256" }],
        }),
        TEST_SECRET,
      ),
    ).toThrow("Invalid target checksum");
  });

  it("throws when targets array is empty", () => {
    expect(() =>
      planDesktopReleaseManifest(buildValidInput({ targets: [] }), TEST_SECRET),
    ).toThrow("Invalid target checksum");
  });

  it("disables auto-update and switches to offline_local_only in degraded mode", () => {
    const output = planDesktopReleaseManifest(
      buildValidInput({ localStorageEngine: "opfs_encrypted" }),
      TEST_SECRET,
      true,
    );

    expect(output.runtimeMode).toBe("offline_local_only");
    expect(output.autoUpdateEnabled).toBe(false);
    expect(output.degradedFallback).toBe(true);
    expect(output.localStorageEngine).toBe("opfs_encrypted");
  });

  it("computes deterministic SHA-256 auditChecksum and verifiable HMAC-SHA256 signature", () => {
    const output = planDesktopReleaseManifest(buildValidInput(), TEST_SECRET);

    const expectedPayload = JSON.stringify({
      tenantId: output.tenantId,
      appVersion: output.appVersion,
      localStorageEngine: output.localStorageEngine,
      runtimeMode: output.runtimeMode,
      autoUpdateEnabled: output.autoUpdateEnabled,
      degradedFallback: output.degradedFallback,
      targets: output.targets,
    });

    const expectedChecksum = createHash("sha256")
      .update(expectedPayload, "utf8")
      .digest("hex");
    const expectedSignature = createHmac("sha256", TEST_SECRET)
      .update(expectedChecksum, "utf8")
      .digest("hex");

    expect(output.auditChecksum).toBe(expectedChecksum);
    expect(output.desktopSignature).toBe(expectedSignature);

    const otherSecretOutput = planDesktopReleaseManifest(
      buildValidInput(),
      "different-signing-secret",
    );
    expect(otherSecretOutput.auditChecksum).toBe(output.auditChecksum);
    expect(otherSecretOutput.desktopSignature).not.toBe(
      output.desktopSignature,
    );
  });
});

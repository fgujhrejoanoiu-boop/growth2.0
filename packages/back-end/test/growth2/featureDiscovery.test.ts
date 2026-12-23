import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discoverFeatureRoutes } from "back-end/src/api/growth2/featureRouteRegistry";

describe("Growth2 feature installation", () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "growth2-modules-"));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("starts in configuration-only mode before any modules are installed", () => {
    expect(discoverFeatureRoutes(join(root, "features"))).toEqual([]);
    expect(discoverFeatureRoutes(root)).toEqual([]);
  });

  it("surfaces an invalid installation path instead of disabling all modules", () => {
    const invalid = join(root, "features");
    writeFileSync(invalid, "invalid");
    expect(() => discoverFeatureRoutes(invalid)).toThrow(
      expect.objectContaining({ code: "ENOTDIR" }),
    );
  });

  it("fails startup when a registered module has a missing dependency", () => {
    writeFileSync(
      join(root, "r16F01.route.js"),
      'require("./unavailable-adapter");',
    );
    expect(() => discoverFeatureRoutes(root)).toThrow(/unavailable-adapter/);
  });
});

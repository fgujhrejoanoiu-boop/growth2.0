import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import express from "express";
import request from "supertest";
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

  it.each([
    [
      'exports.default = { id: "R16-F02", router(req, res) { res.end(req.method); } };',
    ],
    ['exports.default = { id: "R16-F01", router: 42 };'],
  ])("rejects a mismatched ID or non-callable handler (%s)", (source) => {
    writeFileSync(join(root, "r16F01.route.js"), source);
    expect(() => discoverFeatureRoutes(root)).toThrow(
      "Invalid Growth2 feature module",
    );
  });

  it("loads a matching compiled route and ignores unrelated files", async () => {
    writeFileSync(
      join(root, "r16F01.route.js"),
      'exports.default = { id: "R16-F01", router(req, res) { res.json({method: req.method, path: req.path}); } };',
    );
    writeFileSync(
      join(root, "unrelated.js"),
      'throw Error("unrelated file imported");',
    );
    const modules = discoverFeatureRoutes(root);
    expect(modules.map((entry) => entry.id)).toEqual(["R16-F01"]);
    const app = express();
    app.use("/execute", modules[0].router);
    await request(app)
      .post("/execute/run")
      .expect(200, { method: "POST", path: "/run" });
  });

  it("fails startup when a registered module has a missing dependency", () => {
    writeFileSync(
      join(root, "r16F01.route.js"),
      'require("./unavailable-adapter");',
    );
    expect(() => discoverFeatureRoutes(root)).toThrow(/unavailable-adapter/);
  });
});

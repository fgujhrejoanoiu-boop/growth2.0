import { runAnalysis } from "back-end/src/services/growth2AnalysisWorker";
test("cancelled requests never acquire worker capacity", async () => {
  const controller = new AbortController();
  controller.abort();
  await expect(
    runAnalysis("R16-F45", {}, controller.signal),
  ).rejects.toMatchObject({ code: "CANCELLED" });
});
test.each(["invalid", "R16-F00"])(
  "unavailable analysis %s does not disclose request or stack",
  async (id) => {
    await expect(
      runAnalysis(id, { name: "private" }, new AbortController().signal),
    ).rejects.toMatchObject({
      code: "ANALYSIS_UNAVAILABLE",
      message: "The analysis worker is unavailable. Retry the same request.",
    });
  },
);

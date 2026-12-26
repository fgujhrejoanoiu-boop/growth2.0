import { createReadinessProbe } from "back-end/src/services/readiness";

describe("database readiness", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("shares a successful ping and refreshes a short-lived result", async () => {
    let calls = 0;
    const probe = createReadinessProbe(async () => ++calls === 1);
    const first = probe();
    expect(probe()).toBe(first);
    await expect(first).resolves.toBe(true);
    await jest.advanceTimersByTimeAsync(999);
    await expect(probe()).resolves.toBe(true);
    await jest.advanceTimersByTimeAsync(1);
    await expect(probe()).resolves.toBe(false);
    expect(calls).toBe(2);
    expect(jest.getTimerCount()).toBe(0);
  });

  it("reports failures without returning exception details and can recover", async () => {
    let available = false;
    const probe = createReadinessProbe(async () => {
      if (!available) throw new Error("database unavailable");
      return true;
    });
    await expect(probe()).resolves.toBe(false);
    available = true;
    await jest.advanceTimersByTimeAsync(1000);
    await expect(probe()).resolves.toBe(true);
  });

  it("caps a slow response without piling up work or accepting a late success", async () => {
    let complete: (value: boolean) => void;
    const slow = new Promise<boolean>((resolve) => {
      complete = resolve;
    });
    let calls = 0;
    const probe = createReadinessProbe(() =>
      ++calls === 1 ? slow : Promise.resolve(true),
    );
    const first = probe();
    await jest.advanceTimersByTimeAsync(1500);
    await expect(first).resolves.toBe(false);
    await jest.advanceTimersByTimeAsync(5000);
    expect(probe()).toBe(first);
    expect(calls).toBe(1);
    complete!(true);
    await jest.advanceTimersByTimeAsync(0);
    await expect(probe()).resolves.toBe(false);
    await jest.advanceTimersByTimeAsync(1000);
    await expect(probe()).resolves.toBe(true);
    expect(calls).toBe(2);
  });
});

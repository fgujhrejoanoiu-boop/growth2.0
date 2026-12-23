import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
  act,
} from "@testing-library/react";
import { SWRConfig } from "swr";
import { Theme } from "@radix-ui/themes";
import Growth2Console from "@/components/Growth2/Console";
import { groups } from "@/components/Growth2/catalog";

const { transport, query } = vi.hoisted(() => ({
  transport: vi.fn(),
  query: { feature: undefined as string | undefined },
}));
vi.mock("@/services/auth", () => ({
  useAuth: () => ({ orgId: "org", fetchRaw: transport }),
}));
vi.mock("next/router", () => ({ useRouter: () => ({ query }) }));

const empty = {
  total: 0,
  degraded: false,
  executionAvailable: false,
  records: [],
};
const response = (status: number, value: unknown) =>
  new Response(JSON.stringify(value), { status });
function mount(batch = 1) {
  render(
    <Theme>
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <Growth2Console
          batch={batch}
          examples={{ "R16-F01": { name: "Example" } }}
        />
      </SWRConfig>
    </Theme>,
  );
}
afterEach(() => {
  cleanup();
  transport.mockReset();
  query.feature = undefined;
  vi.restoreAllMocks();
});
describe("Growth2 console", () => {
  it.each(Array.from({ length: 16 }, (x, i) => i + 1))(
    "loads batch %i through the selected organization",
    async (batch) => {
      transport.mockResolvedValueOnce(response(200, empty));
      mount(batch);
      expect(
        await screen.findByText(/No saved configurations/),
      ).toBeInTheDocument();
      expect(transport.mock.calls[0][0]).toContain(
        "/" + groups[(batch - 1) * 5].slug + "/configurations",
      );
      expect(screen.getAllByRole("link")).toHaveLength(6);
    },
  );
  it("holds the same key across a network failure and presents conflicts", async () => {
    transport
      .mockResolvedValueOnce(response(200, empty))
      .mockRejectedValueOnce(new Error("Connection lost"))
      .mockResolvedValueOnce(response(409, {}));
    mount();
    fireEvent.click(await screen.findByText("Load example"));
    fireEvent.click(screen.getByText("Save configuration"));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Connection lost",
    );
    fireEvent.click(screen.getByText("Save configuration"));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Refresh"),
    );
    const keys = transport.mock.calls
      .slice(1)
      .map((call) => call[1].headers["Idempotency-Key"]);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[0]).toBe(keys[1]);
  });
  it("avoids sending invalid JSON or a cancelled delete", async () => {
    transport.mockResolvedValueOnce(
      response(200, {
        ...empty,
        degraded: true,
        records: [{ id: "a", name: "Saved", version: 1, status: "ACTIVE" }],
        total: 1,
      }),
    );
    mount();
    fireEvent.change(await screen.findByLabelText("Configuration JSON"), {
      target: { value: "{" },
    });
    fireEvent.click(screen.getByText("Save configuration"));
    expect(await screen.findByRole("alert")).toHaveTextContent("valid JSON");
    vi.spyOn(window, "confirm").mockReturnValue(false);
    await act(async () => {
      fireEvent.click(screen.getByText("Delete"));
    });
    expect(transport).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Resume execution")).toBeInTheDocument();
  });
  it("rejects a feature deep link outside its batch", () => {
    query.feature = "sql-optimizer";
    mount(1);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(transport).not.toHaveBeenCalled();
  });
});

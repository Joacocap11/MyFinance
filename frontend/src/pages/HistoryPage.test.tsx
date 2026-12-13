import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { HistoryPage } from "./HistoryPage";

const accounts = [
  {
    id: 1,
    name: "Cuenta principal",
    currency: "UYU",
    opening_balance: "0.00",
    current_balance: "0.00",
    is_active: true,
    is_default: true,
  },
  {
    id: 2,
    name: "Prex UY",
    currency: "UYU",
    opening_balance: "0.00",
    current_balance: "0.00",
    is_active: true,
    is_default: false,
  },
];

function json(data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  return input instanceof URL ? input.href : input.url;
}

function historyBody(overrides: Record<string, unknown>) {
  return {
    currency: "UYU",
    account_id: null,
    months: [{ month: "2026-08", income: "0.00", expenses: "0.00", net: "0.00" }],
    ...overrides,
  };
}

describe("HistoryPage", () => {
  it("usa la cuenta predeterminada por defecto y navega al mes conservando el alcance", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = requestUrl(input);
      if (url.includes("/reports/history"))
        return Promise.resolve(
          json(
            historyBody({
              account_id: 1,
              months: [
                { month: "2026-08", income: "100.00", expenses: "40.00", net: "60.00" },
              ],
            }),
          ),
        );
      if (url.includes("/settings/accounts"))
        return Promise.resolve(json(accounts));
      return Promise.resolve(json([]));
    });
    vi.stubGlobal("fetch", fetchMock);
    render(
      <MemoryRouter initialEntries={["/historico"]}>
        <HistoryPage />
      </MemoryRouter>,
    );

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("account_id=1"),
        expect.anything(),
      ),
    );
    const row = await screen.findByRole("row", { name: /Agosto de 2026/ });
    expect(row).toHaveAttribute("href", expect.stringContaining("account_id=1"));
  });

  it("agrupa por moneda y mantiene el alcance al cambiar de moneda", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = requestUrl(input);
      if (url.includes("/reports/history")) {
        const currency = url.includes("currency=USD") ? "USD" : "UYU";
        return Promise.resolve(json(historyBody({ currency, account_id: null })));
      }
      if (url.includes("/settings/accounts"))
        return Promise.resolve(json(accounts));
      return Promise.resolve(json([]));
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/historico?grouped=1&currency=UYU"]}>
        <HistoryPage />
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("currency=UYU"),
        expect.anything(),
      ),
    );
    await user.selectOptions(screen.getByLabelText("Moneda"), "USD");
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("currency=USD"),
        expect.anything(),
      ),
    );
  });

  it("muestra un estado vacío cuando la cuenta no tiene meses", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = requestUrl(input);
      if (url.includes("/reports/history"))
        return Promise.resolve(json(historyBody({ account_id: 1, months: [] })));
      if (url.includes("/settings/accounts"))
        return Promise.resolve(json(accounts));
      return Promise.resolve(json([]));
    });
    vi.stubGlobal("fetch", fetchMock);
    render(
      <MemoryRouter initialEntries={["/historico"]}>
        <HistoryPage />
      </MemoryRouter>,
    );
    expect(
      await screen.findByText(/Todavía no hay meses para comparar/),
    ).toBeInTheDocument();
  });
});

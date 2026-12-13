import { describe, expect, it } from "vitest";
import type { Account } from "../api/types";
import { resolveScopeState, scopeLabel, scopeReportQuery } from "./scope";

const accounts: Account[] = [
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
  {
    id: 3,
    name: "Cuenta USD",
    currency: "USD",
    opening_balance: "0.00",
    current_balance: "0.00",
    is_active: true,
    is_default: false,
  },
  {
    id: 4,
    name: "Vieja inactiva",
    currency: "UYU",
    opening_balance: "0.00",
    current_balance: "0.00",
    is_active: false,
    is_default: false,
  },
];

describe("resolveScopeState", () => {
  it("defaults to the default account when there is no scope in the URL", () => {
    const scope = resolveScopeState(new URLSearchParams(), accounts);
    expect(scope).toEqual({ grouped: false, accountId: 1, currency: "UYU" });
  });

  it("falls back to the first account when none is flagged default", () => {
    const noDefault = accounts.map((item) => ({ ...item, is_default: false }));
    const scope = resolveScopeState(new URLSearchParams(), noDefault);
    expect(scope.accountId).toBe(1);
  });

  it("treats a legacy currency-only link as the grouped view", () => {
    const scope = resolveScopeState(
      new URLSearchParams("currency=USD"),
      accounts,
    );
    expect(scope).toEqual({ grouped: true, accountId: 1, currency: "USD" });
  });

  it("honors an explicit account_id with grouped=0", () => {
    const scope = resolveScopeState(
      new URLSearchParams("account_id=2&grouped=0"),
      accounts,
    );
    expect(scope).toEqual({ grouped: false, accountId: 2, currency: "UYU" });
  });

  it("ignores an account_id that no longer belongs to an active account", () => {
    const scope = resolveScopeState(
      new URLSearchParams("account_id=999&grouped=0"),
      accounts,
    );
    expect(scope.accountId).toBe(1);
  });

  it("ignores an account_id pointing at an inactive account", () => {
    const scope = resolveScopeState(
      new URLSearchParams("account_id=4&grouped=0"),
      accounts,
    );
    expect(scope.accountId).toBe(1);
  });

  it("supports an explicit grouped=1 with no accounts yet", () => {
    const scope = resolveScopeState(
      new URLSearchParams("grouped=1&currency=UI"),
      [],
    );
    expect(scope).toEqual({ grouped: true, accountId: 0, currency: "UI" });
  });
});

describe("scopeReportQuery", () => {
  it("builds an account_id query when not grouped", () => {
    expect(
      scopeReportQuery({ grouped: false, accountId: 2, currency: "UYU" }),
    ).toEqual({ account_id: 2 });
  });

  it("builds a currency query when grouped", () => {
    expect(
      scopeReportQuery({ grouped: true, accountId: 2, currency: "USD" }),
    ).toEqual({ currency: "USD" });
  });
});

describe("scopeLabel", () => {
  it("labels the grouped view by currency", () => {
    expect(
      scopeLabel({ grouped: true, accountId: 0, currency: "USD" }, accounts),
    ).toBe("Todas · USD");
  });

  it("labels an individual account by name and currency", () => {
    expect(
      scopeLabel({ grouped: false, accountId: 2, currency: "UYU" }, accounts),
    ).toBe("Prex UY · UYU");
  });
});

import { describe, expect, it } from "@jest/globals";
import type { Account } from "../api/types";
import {
  initialScope,
  pickDefaultAccount,
  reportScopeQuery,
  scopeLabel,
  selectAccountScope,
  selectCurrencyScope,
  toggleGrouped,
} from "./scope";

const accounts: Account[] = [
  { id: 1, name: "Cuenta principal", currency: "UYU", opening_balance: "0.00", current_balance: "0.00", is_active: true, is_default: true, adjustments: [] },
  { id: 2, name: "Prex UY", currency: "UYU", opening_balance: "0.00", current_balance: "0.00", is_active: true, is_default: false, adjustments: [] },
  { id: 3, name: "Cuenta USD", currency: "USD", opening_balance: "0.00", current_balance: "0.00", is_active: true, is_default: false, adjustments: [] },
  { id: 4, name: "Vieja inactiva", currency: "UYU", opening_balance: "0.00", current_balance: "0.00", is_active: false, is_default: false, adjustments: [] },
];

describe("pickDefaultAccount", () => {
  it("picks the account flagged is_default", () => {
    expect(pickDefaultAccount(accounts)?.id).toBe(1);
  });

  it("falls back to the first active account", () => {
    const noDefault = accounts.map(account => ({ ...account, is_default: false }));
    expect(pickDefaultAccount(noDefault)?.id).toBe(1);
  });

  it("ignores inactive accounts", () => {
    expect(pickDefaultAccount([accounts[3]])).toBeUndefined();
  });
});

describe("initialScope", () => {
  it("starts in account mode on the default account's own currency", () => {
    expect(initialScope(accounts)).toEqual({ grouped: false, accountId: 1, currency: "UYU" });
  });

  it("falls back to UYU when there are no accounts", () => {
    expect(initialScope([])).toEqual({ grouped: false, accountId: 0, currency: "UYU" });
  });
});

describe("scope transitions", () => {
  it("switches to an account and adopts its currency", () => {
    expect(selectAccountScope(accounts[2])).toEqual({ grouped: false, accountId: 3, currency: "USD" });
  });

  it("groups by currency without losing the last selected account", () => {
    const scope = selectAccountScope(accounts[1]);
    expect(selectCurrencyScope(scope, "USD")).toEqual({ grouped: true, accountId: 2, currency: "USD" });
  });

  it("restores the previous account when ungrouping", () => {
    const grouped = selectCurrencyScope(selectAccountScope(accounts[1]), "USD");
    expect(toggleGrouped(grouped, false)).toEqual({ grouped: false, accountId: 2, currency: "USD" });
  });
});

describe("reportScopeQuery", () => {
  it("queries by account when not grouped", () => {
    expect(reportScopeQuery({ grouped: false, accountId: 2, currency: "UYU" })).toEqual({ account_id: 2 });
  });

  it("queries by currency when grouped", () => {
    expect(reportScopeQuery({ grouped: true, accountId: 2, currency: "USD" })).toEqual({ currency: "USD" });
  });
});

describe("scopeLabel", () => {
  it("labels the grouped view", () => {
    expect(scopeLabel({ grouped: true, accountId: 0, currency: "USD" }, accounts)).toBe("Todas · USD");
  });

  it("labels an individual account", () => {
    expect(scopeLabel({ grouped: false, accountId: 2, currency: "UYU" }, accounts)).toBe("Prex UY · UYU");
  });
});

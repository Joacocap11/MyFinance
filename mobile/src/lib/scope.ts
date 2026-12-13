import type { Account, Currency } from "../api/types";

/**
 * Shared "financial scope" for Resumen and Reportes: either a single
 * account or every one of the owner's accounts grouped by currency (never
 * both, never mixing currencies). Mirrors the web app's `lib/scope.ts` so
 * both clients apply the exact same rule.
 */
export interface ScopeState {
  grouped: boolean;
  accountId: number;
  currency: Currency;
}

export function activeAccounts(accounts: Account[]): Account[] {
  return accounts.filter(account => account.is_active);
}

export function pickDefaultAccount(accounts: Account[]): Account | undefined {
  const active = activeAccounts(accounts);
  return active.find(account => account.is_default) ?? active[0];
}

export function initialScope(accounts: Account[]): ScopeState {
  const account = pickDefaultAccount(accounts);
  return account
    ? { grouped: false, accountId: account.id, currency: account.currency }
    : { grouped: false, accountId: 0, currency: "UYU" };
}

export function selectAccountScope(account: Account): ScopeState {
  return { grouped: false, accountId: account.id, currency: account.currency };
}

export function selectCurrencyScope(scope: ScopeState, currency: Currency): ScopeState {
  return { grouped: true, accountId: scope.accountId, currency };
}

/** Switching the grouping checkbox never forgets the other side's value. */
export function toggleGrouped(scope: ScopeState, grouped: boolean): ScopeState {
  return { ...scope, grouped };
}

export function reportScopeQuery(scope: ScopeState): { account_id: number } | { currency: Currency } {
  return scope.grouped ? { currency: scope.currency } : { account_id: scope.accountId };
}

export function scopeLabel(scope: ScopeState, accounts: Account[]): string {
  if (scope.grouped) return `Todas · ${scope.currency}`;
  const account = accounts.find(item => item.id === scope.accountId);
  return account ? `${account.name} · ${account.currency}` : "Sin cuenta";
}

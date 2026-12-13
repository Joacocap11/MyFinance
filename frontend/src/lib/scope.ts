import type { Account, Currency } from "../api/types";
import { getDefaultAccount } from "./format";

/**
 * Shared "financial scope" resolution for Resumen and Histórico: either a
 * single account or every one of the owner's accounts grouped by currency
 * (never both, and never mixing currencies). State lives in the URL so
 * back/forward and shared links behave predictably, and both pages read the
 * exact same params so switching between them keeps the scope.
 */
export interface ScopeState {
  grouped: boolean;
  accountId: number;
  currency: Currency;
}

const CURRENCIES: Currency[] = ["UYU", "USD", "UI"];

export function isCurrency(value: string | null | undefined): value is Currency {
  return !!value && (CURRENCIES as string[]).includes(value);
}

/** Active accounts only: inactive accounts are never selectable as a scope. */
export function selectableAccounts(accounts: Account[]): Account[] {
  return accounts.filter((item) => item.is_active);
}

export function resolveScopeState(
  search: URLSearchParams,
  accounts: Account[],
): ScopeState {
  const active = selectableAccounts(accounts);
  const defaultAccount = getDefaultAccount(active);
  const accountParam = search.get("account_id");
  const currencyParam = search.get("currency");
  const groupedParam = search.get("grouped");

  const requestedAccount = accountParam
    ? active.find((item) => String(item.id) === accountParam)
    : undefined;
  const fallbackAccount = requestedAccount ?? defaultAccount;
  const accountId = fallbackAccount?.id ?? 0;
  const currency = isCurrency(currencyParam)
    ? currencyParam
    : (fallbackAccount?.currency ?? "UYU");

  // Links shared before grouping existed only ever carried `currency`: honor
  // that as a request for the grouped view so old bookmarks keep working.
  const legacyGroupedLink = !accountParam && !!currencyParam && groupedParam === null;
  const grouped = groupedParam === "1" || legacyGroupedLink;

  return { grouped, accountId, currency };
}

export function scopeSearchPatch(scope: ScopeState): Record<string, string> {
  return {
    grouped: scope.grouped ? "1" : "0",
    account_id: String(scope.accountId || ""),
    currency: scope.currency,
  };
}

export function applyScopePatch(
  search: URLSearchParams,
  patch: Record<string, string>,
): URLSearchParams {
  const next = new URLSearchParams(search);
  Object.entries(patch).forEach(([key, value]) => {
    if (value) next.set(key, value);
    else next.delete(key);
  });
  return next;
}

export function scopeReportQuery(
  scope: ScopeState,
): { account_id: number } | { currency: Currency } {
  return scope.grouped ? { currency: scope.currency } : { account_id: scope.accountId };
}

export function scopeLabel(scope: ScopeState, accounts: Account[]): string {
  if (scope.grouped) return `Todas · ${scope.currency}`;
  const account = accounts.find((item) => item.id === scope.accountId);
  return account ? `${account.name} · ${account.currency}` : "Sin cuenta";
}

import * as SecureStore from "expo-secure-store";
import { API_BASE_URL } from "../config/api";
import type { Account, AccountInput, Category, Currency, HistoryReport, MonthlyBudget, MonthlyReport, RecurringExpense, Reconciliation, Session, Transaction, TransactionInput, TransactionPage, MovementFilters } from "./types";

function scopeQuery(scope: { account_id: number } | { currency: Currency }): string {
  return "account_id" in scope ? `account_id=${scope.account_id}` : `currency=${scope.currency}`;
}

const SESSION_KEY = "myfinance.session";
const LAST_LOGIN_EMAIL_KEY = "last_login_email";
const SESSION_VERSION = 2;
let session: Session | null = null;
let refreshPromise: Promise<boolean> | null = null;
let onSessionExpired: (() => void | Promise<void>) | undefined;

export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly body?: unknown) { super(message); this.name = "ApiError"; }
}

export function setSessionExpiredHandler(handler: (() => void | Promise<void>) | undefined) { onSessionExpired = handler; }
export function getSession() { return session; }
function isSession(value: unknown): value is Session {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<Session> & { version?: unknown };
  return (candidate.version === undefined || candidate.version === 1 || candidate.version === SESSION_VERSION)
    && typeof candidate.access_token === "string" && candidate.access_token.length > 0
    && typeof candidate.refresh_token === "string" && candidate.refresh_token.length > 0
    && candidate.token_type === "bearer" && typeof candidate.expires_in === "number"
    && !!candidate.user && typeof candidate.user.id === "number" && typeof candidate.user.email === "string";
}
export async function loadStoredSession(): Promise<Session | null> {
  const stored = await SecureStore.getItemAsync(SESSION_KEY);
  if (!stored) { session = null; return null; }
  try {
    const parsed: unknown = JSON.parse(stored);
    if (!isSession(parsed)) { await clearSession(); return null; }
    session = { ...parsed, version: SESSION_VERSION };
    if ((parsed as { version?: number }).version !== SESSION_VERSION) await persistSession();
    return session;
  } catch { await clearSession(); return null; }
}
async function persistSession() { if (session) await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session)); }
export async function saveSession(value: Session) { session = { ...value, version: SESSION_VERSION }; await persistSession(); }
export async function clearSession() {
  session = null;
  try { await SecureStore.deleteItemAsync(SESSION_KEY); } catch { /* local state is authoritative when storage is unavailable */ }
}
export async function loadLastLoginEmail(): Promise<string> { return (await SecureStore.getItemAsync(LAST_LOGIN_EMAIL_KEY)) ?? ""; }
export async function saveLastLoginEmail(email: string) { await SecureStore.setItemAsync(LAST_LOGIN_EMAIL_KEY, email.trim().toLowerCase()); }

async function refresh(): Promise<boolean> {
  if (!session?.refresh_token) return false;
  if (!refreshPromise) {
    const refreshToken = session.refresh_token;
    refreshPromise = fetch(`${API_BASE_URL}/auth/refresh`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: refreshToken }) })
      .then(async response => {
        if (!response.ok) return false;
        const tokens = await response.json() as Pick<Session, "access_token" | "refresh_token" | "token_type" | "expires_in">;
        if (!tokens.access_token || !tokens.refresh_token || tokens.token_type !== "bearer") return false;
        await saveSession({ ...session!, ...tokens });
        return true;
      }).catch(() => false).finally(() => { refreshPromise = null; });
  }
  const refreshed = await refreshPromise;
  if (!refreshed) { await clearSession(); await onSessionExpired?.(); }
  return refreshed;
}

async function request<T>(path: string, init?: RequestInit, retried = false): Promise<T> {
  const headers = new Headers(init?.headers);
  if (session?.access_token) headers.set("Authorization", `Bearer ${session.access_token}`);
  if (init?.body) headers.set("Content-Type", "application/json");
  let response: Response;
  try { response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers }); }
  catch { throw new ApiError(0, "No se pudo conectar con MyFinance. Verificá la red o que el servidor esté disponible."); }
  if (response.status === 401 && !retried && path !== "/auth/login" && path !== "/auth/refresh" && await refresh()) return request<T>(path, init, true);
  if (!response.ok) {
    let body: unknown; try { body = await response.json(); } catch { body = undefined; }
    const detail = typeof (body as { detail?: unknown })?.detail === "string" ? (body as { detail: string }).detail : `No se pudo completar la solicitud (${response.status})`;
    throw new ApiError(response.status, detail, body);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export const api = {
  auth: {
    login: async (email: string, password: string) => {
      const tokens = await request<Session>("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
      await saveSession(tokens);
      return tokens;
    },
    me: () => request<{ id: number; email: string }>("/auth/me"),
    changePassword: (currentPassword: string, newPassword: string) => request<{ detail: string }>("/auth/change-password", { method: "POST", body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }) }),
  },
  dashboard: (month: string, scope: { account_id: number } | { currency: Currency }) => request<MonthlyReport>(`/reports/monthly?month=${month}&${scopeQuery(scope)}`),
  history: (months: number, scope: { account_id: number } | { currency: Currency }) => request<HistoryReport>(`/reports/history?months=${months}&${scopeQuery(scope)}`),
  accounts: () => request<Account[]>("/settings/accounts"),
  reconcileAccount: (id: number, input: { actual_balance: string; date: string; note: string }) => request<Reconciliation>(`/settings/accounts/${id}/reconcile`, { method: "POST", body: JSON.stringify(input) }),
  createAccount: (input: AccountInput) => request<Account>("/settings/accounts", { method: "POST", body: JSON.stringify(input) }),
  account: (id: number) => request<Account>(`/settings/accounts/${id}`),
  updateAccount: (id: number, input: { name?: string; is_active?: boolean }) => request<Account>(`/settings/accounts/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  categories: (kind?: "income" | "expense") => request<Category[]>(`/settings/categories${kind ? `?kind=${kind}` : ""}`),
  createCategory: (input: { name: string; kind: "income" | "expense"; parent_id?: number | null }) => request<Category>("/settings/categories", { method: "POST", body: JSON.stringify(input) }),
  updateCategory: (id: number, input: { name?: string; parent_id?: number | null; is_active?: boolean }) => request<Category>(`/settings/categories/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  transactions: (filters: MovementFilters = {}) => { const params = new URLSearchParams({ page: String(filters.page ?? 1), page_size: String(filters.page_size ?? 50) }); Object.entries(filters).forEach(([key, value]) => { if (key !== "page" && key !== "page_size" && value !== undefined) params.set(key, String(value)); }); return request<TransactionPage>(`/transactions?${params.toString()}`); },
  transaction: (id: number) => request<Transaction>(`/transactions/${id}`),
  createTransaction: (input: TransactionInput) => request<Transaction>("/transactions", { method: "POST", body: JSON.stringify(input) }),
  updateTransaction: (id: number, input: Partial<TransactionInput>) => request<Transaction>(`/transactions/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  voidTransaction: (id: number) => request<Transaction>(`/transactions/${id}/void`, { method: "POST" }),
  recurring: () => request<RecurringExpense[]>("/settings/recurring-expenses"),
  createRecurring: (input: Omit<RecurringExpense, "id" | "is_active"> & { is_active?: boolean }) => request<RecurringExpense>("/settings/recurring-expenses", { method: "POST", body: JSON.stringify(input) }),
  updateRecurring: (id: number, input: Partial<Omit<RecurringExpense, "id">>) => request<RecurringExpense>(`/settings/recurring-expenses/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  budget: (currency: "UYU" | "USD" | "UI") => request<MonthlyBudget>(`/settings/monthly-budget?currency=${currency}`),
  updateBudget: (currency: "UYU" | "USD" | "UI", amount: string | null) => request<MonthlyBudget>(`/settings/monthly-budget?currency=${currency}`, { method: "PUT", body: JSON.stringify({ amount }) }),
};
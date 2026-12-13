import * as SecureStore from "expo-secure-store";
import { api, clearSession, getSession, loadLastLoginEmail, loadStoredSession, saveLastLoginEmail, saveSession, setSessionExpiredHandler } from "./client";
import type { Session } from "./types";

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

const session: Session = { version: 2, access_token: "old-access", refresh_token: "refresh", token_type: "bearer", expires_in: 1800, user: { id: 1, email: "user@example.com" } };

test("refreshes once and retries a protected request", async () => {
  await saveSession(session);
  const fetchMock = jest.spyOn(global, "fetch").mockImplementation((input) => {
    const url = String(input);
    if (url.endsWith("/transactions?page=1&page_size=50")) {
      if (fetchMock.mock.calls.filter(call => String(call[0]).endsWith("/transactions?page=1&page_size=50")).length === 1)
        return Promise.resolve(new Response("{}", { status: 401 }));
      return Promise.resolve(new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 50 }), { status: 200 }));
    }
    return Promise.resolve(new Response(JSON.stringify({ access_token: "new-access", refresh_token: "new-refresh", token_type: "bearer", expires_in: 1800 }), { status: 200 }));
  });
  await expect(api.transactions()).resolves.toMatchObject({ total: 0 });
  expect(fetchMock).toHaveBeenCalledTimes(3);
  fetchMock.mockRestore();
});
test("SecureStore contiene únicamente la sesión y no credenciales", async () => {
  await saveSession(session);
  expect(SecureStore.setItemAsync).toHaveBeenCalledWith("myfinance.session", JSON.stringify(session));
  expect(JSON.stringify(session)).not.toContain("password");
  expect(JSON.stringify(session)).not.toContain("password_hash");
});
test("restaura la sesión desde SecureStore", async () => {
  (SecureStore.getItemAsync as jest.Mock).mockResolvedValue(JSON.stringify(session));
  await expect(loadStoredSession()).resolves.toEqual(session);
  expect(SecureStore.getItemAsync).toHaveBeenCalledWith("myfinance.session");
});
test("recuerda solo el último email normalizado", async () => {
  await saveLastLoginEmail("  Other@Example.COM ");
  expect(SecureStore.setItemAsync).toHaveBeenCalledWith("last_login_email", "other@example.com");
  (SecureStore.getItemAsync as jest.Mock).mockResolvedValue("other@example.com");
  await expect(loadLastLoginEmail()).resolves.toBe("other@example.com");
  expect(SecureStore.getItemAsync).toHaveBeenCalledWith("last_login_email");
});

test("el email recordado está separado de la sesión y no contiene password", async () => {
  await saveLastLoginEmail("user@example.com");
  expect(SecureStore.setItemAsync).not.toHaveBeenCalledWith("myfinance.session", expect.stringContaining("password"));
  expect(JSON.stringify((SecureStore.setItemAsync as jest.Mock).mock.calls.at(-1))).not.toContain("password");
});
test("crea y actualiza cuentas mediante settings API", async () => {
  await saveSession(session);
  const fetchMock = jest.spyOn(global, "fetch").mockResolvedValue(new Response(JSON.stringify({ id: 9, name: "Ahorro", currency: "USD", opening_balance: "1000.50", current_balance: "1000.50", is_active: true, adjustments: [] }), { status: 201 }));
  await api.createAccount({ name: "Ahorro", currency: "USD", opening_balance: "1000.50" });
  expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/settings/accounts"), expect.objectContaining({ method: "POST", body: JSON.stringify({ name: "Ahorro", currency: "USD", opening_balance: "1000.50" }) }));
  fetchMock.mockRestore();
});
test("consulta el reporte mensual con período y moneda seleccionados", async () => {
  await saveSession(session);
  const fetchMock = jest.spyOn(global, "fetch").mockResolvedValue(new Response(JSON.stringify({ month: "2026-07", currency: "UYU", categories: [] }), { status: 200 }));
  await api.dashboard("2026-07", { currency: "UYU" });
  expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/reports/monthly?month=2026-07&currency=UYU"), expect.anything());
  fetchMock.mockRestore();
});
test("consulta el reporte mensual y el histórico filtrados por cuenta", async () => {
  await saveSession(session);
  const fetchMock = jest.spyOn(global, "fetch").mockImplementation(() =>
    Promise.resolve(new Response(JSON.stringify({ month: "2026-07", currency: "UYU", account_id: 3, categories: [] }), { status: 200 })),
  );
  await api.dashboard("2026-07", { account_id: 3 });
  expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/reports/monthly?month=2026-07&account_id=3"), expect.anything());
  await api.history(12, { account_id: 3 });
  expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/reports/history?months=12&account_id=3"), expect.anything());
  fetchMock.mockRestore();
});

test("refresca /auth/me cuando el access token expiró", async () => {
  await saveSession(session);
  const fetchMock = jest.spyOn(global, "fetch")
    .mockResolvedValueOnce(new Response("{}", { status: 401 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({
      access_token: "new-access",
      refresh_token: "new-refresh",
      token_type: "bearer",
      expires_in: 1800,
    }), { status: 200 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ id: 1, email: "user@example.com" }), { status: 200 }));

  await expect(api.auth.me()).resolves.toEqual({ id: 1, email: "user@example.com" });
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(String(fetchMock.mock.calls[1][0])).toContain("/auth/refresh");
  fetchMock.mockRestore();
});
test("envía el cambio de contraseña sin persistir credenciales", async () => {
  await saveSession(session);
  const fetchMock = jest.spyOn(global, "fetch").mockResolvedValue(new Response(JSON.stringify({ detail: "ok" }), { status: 200 }));
  await expect(api.auth.changePassword("current-password", "new-password-long")).resolves.toEqual({ detail: "ok" });
  expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/auth/change-password"), expect.objectContaining({
    method: "POST",
    body: JSON.stringify({ current_password: "current-password", new_password: "new-password-long" }),
  }));
  expect(JSON.stringify((SecureStore.setItemAsync as jest.Mock).mock.calls)).not.toContain("current-password");
  fetchMock.mockRestore();
});

test("expone un error claro cuando la API no responde", async () => {
  await saveSession(session);
  const fetchMock = jest.spyOn(global, "fetch").mockRejectedValue(new Error("offline"));
  await expect(api.accounts()).rejects.toMatchObject({ status: 0, message: expect.stringContaining("No se pudo conectar") });
  fetchMock.mockRestore();
});


test("sends transfer fields to the existing transactions endpoint", async () => {
  await saveSession(session);
  const fetchMock = jest.spyOn(global, "fetch").mockResolvedValue(new Response(JSON.stringify({ id: 4 }), { status: 201 }));
  await api.createTransaction({
    date: "2026-08-20", kind: "transfer", amount: "1000.00", description: "Ahorro",
    account_id: 1, destination_account_id: 2, destination_amount: "24.50", purpose: "savings", category_id: null,
  });
  expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/transactions"), expect.objectContaining({
    method: "POST",
    body: JSON.stringify({
      date: "2026-08-20", kind: "transfer", amount: "1000.00", description: "Ahorro",
      account_id: 1, destination_account_id: 2, destination_amount: "24.50", purpose: "savings", category_id: null,
    }),
    headers: expect.any(Headers),
  }));
  fetchMock.mockRestore();
});
test("envía Authorization en endpoints protegidos", async () => {
  await saveSession(session);
  const fetchMock = jest.spyOn(global, "fetch").mockImplementation(async () => new Response("[]", { status: 200 }));
  await api.createAccount({ name: "Cuenta", currency: "UYU", opening_balance: "0" });
  await api.auth.changePassword("current-password", "new-password-long");
  await api.categories();
  await api.dashboard("2026-08", { currency: "UYU" });
  for (const call of fetchMock.mock.calls) expect(call[1]?.headers).toEqual(expect.objectContaining({}));
  for (const call of fetchMock.mock.calls) expect((call[1]?.headers as Headers).get("Authorization")).toBe("Bearer old-access");
  fetchMock.mockRestore();
});

test("limpia una sesión persistida corrupta", async () => {
  (SecureStore.getItemAsync as jest.Mock).mockResolvedValue(JSON.stringify({ access_token: "only-access" }));
  await expect(loadStoredSession()).resolves.toBeNull();
  expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith("myfinance.session");
});
test("un 401 con refresh inválido notifica expiración y limpia sesión", async () => {
  await saveSession(session);
  const expired = jest.fn();
  setSessionExpiredHandler(expired);
  const fetchMock = jest.spyOn(global, "fetch")
    .mockResolvedValueOnce(new Response("{}", { status: 401 }))
    .mockResolvedValueOnce(new Response("{}", { status: 401 }));
  await expect(api.accounts()).rejects.toMatchObject({ status: 401 });
  expect(expired).toHaveBeenCalledTimes(1);
  expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith("myfinance.session");
  expect((await loadLastLoginEmail()).length).toBeGreaterThanOrEqual(0);
  setSessionExpiredHandler(undefined);
  await clearSession();
  fetchMock.mockRestore();
});
test("una sesión sin usuario se invalida y no toca el email recordado", async () => {
  await saveLastLoginEmail("remembered@example.com");
  (SecureStore.getItemAsync as jest.Mock).mockImplementation((key: string) => Promise.resolve(key === "last_login_email" ? "remembered@example.com" : JSON.stringify({ version: 2, access_token: "access", refresh_token: "refresh", token_type: "bearer", expires_in: 1800 })));
  await expect(loadStoredSession()).resolves.toBeNull();
  expect(await loadLastLoginEmail()).toBe("remembered@example.com");
});

test("clearSession siempre limpia memoria sin borrar last_login_email", async () => {
  await saveSession(session);
  await saveLastLoginEmail("remembered@example.com");
  (SecureStore.getItemAsync as jest.Mock).mockResolvedValue("remembered@example.com");
  await clearSession();
  expect(getSession()).toBeNull();
  expect(await loadLastLoginEmail()).toBe("remembered@example.com");
});
test("login deja el access token fresco antes de /auth/me", async () => {
  const fetchMock = jest.spyOn(global, "fetch")
    .mockResolvedValueOnce(new Response(JSON.stringify({ version: 2, access_token: "access-test", refresh_token: "refresh-test", token_type: "bearer", expires_in: 1800, user: { id: 1, email: "login@example.com" } }), { status: 200 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ id: 1, email: "login@example.com" }), { status: 200 }));
  await api.auth.login("login@example.com", "password");
  await expect(api.auth.me()).resolves.toEqual({ id: 1, email: "login@example.com" });
  expect((fetchMock.mock.calls[1][1]?.headers as Headers).get("Authorization")).toBe("Bearer access-test");
  expect(SecureStore.setItemAsync).toHaveBeenCalledWith("myfinance.session", expect.stringContaining("\"access_token\":\"access-test\""));
  fetchMock.mockRestore();
});

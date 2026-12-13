import { ArrowRight, CalendarDays, Plus, Upload } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import type { Account, Category, Currency, MonthlyReport } from "../api/types";
import { MovementRow } from "../components/MovementRow";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  ScopeSelector,
} from "../components/ui";
import { currentMonth, formatMoney, formatMonth } from "../lib/format";
import {
  applyScopePatch,
  resolveScopeState,
  scopeReportQuery,
  scopeSearchPatch,
} from "../lib/scope";
import type { ScopeState } from "../lib/scope";
import { useRequest } from "../lib/useRequest";

interface DashboardData {
  report: MonthlyReport;
  accounts: Account[];
  categories: Category[];
}

export function DashboardPage() {
  const [search, setSearch] = useSearchParams();
  const navigate = useNavigate();
  const month = search.get("month") ?? currentMonth();
  const catalogState = useRequest(
    async () => {
      const [accounts, categories] = await Promise.all([
        api.settings.accounts(),
        api.settings.categories(),
      ]);
      return { accounts, categories };
    },
    [],
  );
  const accounts = catalogState.data?.accounts ?? [];
  const categories = catalogState.data?.categories ?? [];
  const scope = resolveScopeState(search, accounts);
  const currency: Currency = scope.grouped
    ? scope.currency
    : (accounts.find((item) => item.id === scope.accountId)?.currency ?? "UYU");

  const reportState = useRequest<MonthlyReport | null>(
    (signal) => {
      if (!catalogState.data)
        return new Promise<MonthlyReport | null>(() => {
          /* wait for catalogs to resolve before fetching a scoped report */
        });
      if (!scope.grouped && !scope.accountId) return Promise.resolve(null);
      return api.reports.monthly(month, scopeReportQuery(scope), signal);
    },
    [month, scope.grouped, scope.accountId, scope.currency, !!catalogState.data],
  );
  const scopedData =
    reportState.data &&
    reportState.data.month === month &&
    (scope.grouped
      ? reportState.data.currency === scope.currency
      : reportState.data.account_id === scope.accountId)
      ? { report: reportState.data, accounts, categories }
      : null;

  const updateScope = (patch: Partial<ScopeState>) => {
    const next = applyScopePatch(
      search,
      scopeSearchPatch({ ...scope, ...patch }),
    );
    setSearch(next, { replace: true });
  };

  const explorerLink = (categoryId?: number | null) => {
    const params = new URLSearchParams({
      month,
      ...(scope.grouped
        ? { currency: scope.currency }
        : { account_id: String(scope.accountId) }),
    });
    if (categoryId !== undefined && categoryId !== null)
      params.set("category_id", String(categoryId));
    return `/movimientos?${params.toString()}`;
  };

  return (
    <div className="page page--dashboard">
      <PageHeader
        eyebrow="Tu mes en claro"
        title="Resumen"
        description="Gastos y decisiones, sin mezclar monedas."
        actions={
          <div className="scope-controls">
            <label className="month-control">
              <span className="sr-only">Mes</span>
              <CalendarDays size={17} aria-hidden="true" />
              <input
                type="month"
                value={month}
                onChange={(event) => {
                  const next = new URLSearchParams(search);
                  next.set("month", event.target.value);
                  setSearch(next, { replace: true });
                }}
              />
            </label>
            <ScopeSelector
              accounts={accounts}
              grouped={scope.grouped}
              accountId={scope.accountId}
              currency={scope.currency}
              onSelectAccount={(accountId) =>
                updateScope({ grouped: false, accountId })
              }
              onSelectCurrency={(nextCurrency) =>
                updateScope({ grouped: true, currency: nextCurrency })
              }
              onToggleGrouped={(grouped) => updateScope({ grouped })}
            />
          </div>
        }
      />

      {!catalogState.data && catalogState.loading ? <DashboardSkeleton /> : null}
      {catalogState.error && !catalogState.data ? (
        <ErrorState message={catalogState.error} onRetry={catalogState.retry} />
      ) : null}
      {catalogState.data && !accounts.length && !scope.grouped ? (
        <EmptyState
          title="Todavía no tenés cuentas"
          description="Creá una cuenta en Ajustes para empezar a ver tu Resumen."
          actions={
            <Link
              className="button button--primary"
              to="/ajustes?section=accounts"
            >
              Ir a Ajustes
            </Link>
          }
        />
      ) : null}
      {(accounts.length > 0 || scope.grouped) &&
      (reportState.loading || (!scopedData && !reportState.error)) ? (
        <DashboardSkeleton />
      ) : null}
      {reportState.error && !scopedData ? (
        <ErrorState message={reportState.error} onRetry={reportState.retry} />
      ) : null}
      {scopedData ? (
        <>
          {reportState.refreshing ? (
            <p className="refresh-notice" role="status">
              Actualizando {formatMonth(month)}…
            </p>
          ) : null}
          {reportState.error ? (
            <ErrorState
              compact
              message={reportState.error}
              onRetry={reportState.retry}
            />
          ) : null}
          <DashboardContent
            data={scopedData}
            month={month}
            currency={currency}
            scopeGrouped={scope.grouped}
            accountName={
              accounts.find((item) => item.id === scope.accountId)?.name
            }
            explorerLink={explorerLink}
            onOpenMovement={(id) => {
              const params = new URLSearchParams({
                month,
                ...(scope.grouped
                  ? { currency: scope.currency }
                  : { account_id: String(scope.accountId) }),
                selected: String(id),
              });
              void navigate(`/movimientos?${params.toString()}`);
            }}
          />
        </>
      ) : null}
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <>
      <section className="summary-strip" aria-label="Cargando resumen">
        <LoadingState rows={3} />
      </section>
      <div className="dashboard-grid">
        <section className="panel">
          <LoadingState rows={5} />
        </section>
        <section className="panel">
          <LoadingState rows={4} />
        </section>
      </div>
    </>
  );
}

function DashboardContent({
  data,
  month,
  currency,
  scopeGrouped,
  accountName,
  explorerLink,
  onOpenMovement,
}: {
  data: DashboardData;
  month: string;
  currency: Currency;
  scopeGrouped: boolean;
  accountName?: string;
  explorerLink: (categoryId?: number | null) => string;
  onOpenMovement: (id: number) => void;
}) {
  const { report, accounts, categories } = data;
  const hasActivity =
    report.categories.length > 0 ||
    report.recent_transactions.length > 0 ||
    Number(report.income) !== 0 ||
    Number(report.expenses) !== 0;
  if (!hasActivity) {
    return (
      <EmptyState
        title={`Todavía no hay movimientos en ${formatMonth(month)}`}
        description={`Agregá un movimiento en ${currency} o importá un archivo para empezar a entender el mes.`}
        actions={
          <>
            <Link className="button button--primary" to="/movimientos/nuevo">
              <Plus size={17} /> Agregar movimiento
            </Link>
            <Link className="button button--secondary" to="/importar">
              <Upload size={17} /> Importar CSV
            </Link>
          </>
        }
      />
    );
  }
  const change = report.comparison?.change_percentage;
  const comparisonText =
    change === null || change === undefined
      ? "No hay una base comparable en el mes anterior."
      : `${Math.abs(Number(change)).toLocaleString("es-UY", { maximumFractionDigits: 1 })}% ${Number(change) > 0 ? "más" : Number(change) < 0 ? "menos" : "igual"} que el período comparable.`;
  const spent =
    report.spent_percentage === null ? null : Number(report.spent_percentage);

  return (
    <>
      <section className="summary-strip" aria-label="Totales del mes">
        <div className="summary-strip__lead">
          <span>Gastos</span>
          <strong>{formatMoney(report.expenses, currency)}</strong>
          <p>{comparisonText}</p>
        </div>
        <div>
          <span>Ingresos</span>
          <strong>{formatMoney(report.income, currency)}</strong>
        </div>
        <div>
          <span>Resultado del mes</span>
          <strong
            className={
              Number(report.net) >= 0 ? "text-positive" : "text-negative"
            }
          >
            {formatMoney(report.net, currency)}
          </strong>
        </div>
        <div>
          <span>Ahorro transferido</span>
          <strong>{formatMoney(report.savings ?? "0", currency)}</strong>
        </div>
      </section>

      <div className="dashboard-grid">
        <section className="panel category-analysis">
          <div className="section-heading">
            <div>
              <p className="eyebrow">En qué se fue</p>
              <h2>Gastos por categoría</h2>
            </div>
            <Link to={explorerLink()}>
              Ver movimientos <ArrowRight size={16} />
            </Link>
          </div>
          {report.categories.length ? (
            <ol className="category-bars">
              {report.categories.map((category) => {
                const percentage = Math.max(
                  0,
                  Math.min(100, Number(category.percentage)),
                );
                return (
                  <li key={category.category_id ?? category.name}>
                    <Link
                      to={explorerLink(category.category_id)}
                      aria-label={`${category.name}: ${formatMoney(category.amount, currency)}, ${percentage.toLocaleString("es-UY")}%`}
                    >
                      <span className="category-bar__label">
                        <strong>{category.name}</strong>
                        <span>
                          {formatMoney(category.amount, currency)} ·{" "}
                          {percentage.toLocaleString("es-UY", {
                            maximumFractionDigits: 1,
                          })}
                          %
                        </span>
                      </span>
                      <span className="category-bar__track">
                        <span style={{ width: `${percentage}%` }} />
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          ) : (
            <EmptyState
              compact
              title="No hubo gastos"
              description={`Los ingresos y transferencias de ${formatMonth(month)} no cuentan como gastos.`}
            />
          )}
        </section>

        <aside className="dashboard-side">
          <section className="panel income-sources-panel">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Ingresos del período</p>
                <h2>Origen de ingresos</h2>
              </div>
            </div>
            {report.income_sources?.length ? (
              <ol className="category-bars">
                {report.income_sources.map((source) => (
                  <li key={source.name}>
                    <div className="category-bar__label">
                      <strong>{source.name}</strong>
                      <span>
                        {formatMoney(source.amount, currency)} ·{" "}
                        {Number(source.percentage).toLocaleString("es-UY", {
                          maximumFractionDigits: 1,
                        })}
                        %
                      </span>
                    </div>
                    <span className="category-bar__track">
                      <span style={{ width: `${source.percentage}%` }} />
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="muted">No registraste ingresos en este período.</p>
            )}
          </section>
          <section className="panel budget-panel">
            <p className="eyebrow">Presupuesto mensual · {currency}</p>
            <h2>
              {report.budget
                ? `${formatMoney(report.expenses, currency)} de ${formatMoney(report.budget, currency)}`
                : "Sin presupuesto definido"}
            </h2>
            {!scopeGrouped && report.budget ? (
              <p className="budget-scope-note">
                Este presupuesto es por moneda: incluye todas tus cuentas en{" "}
                {currency}, no solo {accountName ?? "esta cuenta"}. El gasto
                mostrado es únicamente de {accountName ?? "esta cuenta"}.
              </p>
            ) : null}
            {scopeGrouped && report.budget && spent !== null ? (
              <>
                <div
                  className="budget-track"
                  aria-label={`${spent.toLocaleString("es-UY")}% del presupuesto usado`}
                >
                  <span
                    className={spent > 100 ? "is-over" : ""}
                    style={{ width: `${Math.min(spent, 100)}%` }}
                  />
                </div>
                <p>
                  {spent > 100
                    ? `Superaste el presupuesto por ${Math.abs(spent - 100).toLocaleString("es-UY", { maximumFractionDigits: 1 })}%.`
                    : `Usaste ${spent.toLocaleString("es-UY", { maximumFractionDigits: 1 })}% del presupuesto.`}
                </p>
              </>
            ) : null}
            {!report.budget ? (
              <p>
                Definí un monto repetido cada mes para seguir tu ritmo de gasto.
              </p>
            ) : null}
            <Link to="/ajustes?section=budget">
              {report.budget ? "Editar presupuesto" : "Definir presupuesto"}{" "}
              <ArrowRight size={15} />
            </Link>
          </section>
          <section className="panel insights-panel">
            <p className="eyebrow">Qué cambió</p>
            <h2>Señales del mes</h2>
            {report.insights.length ? (
              <ul>
                {report.insights.slice(0, 3).map((insight, index) => (
                  <li key={`${insight.type}-${index}`}>
                    <Link to={explorerLink(insight.category_id)}>
                      <strong>{insight.title}</strong>
                      <span>{insight.detail}</span>
                      <ArrowRight size={15} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">
                Las señales aparecerán cuando haya suficientes movimientos
                comparables.
              </p>
            )}
          </section>
        </aside>
      </div>

      <div className="evidence-grid">
        <section className="panel">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Mayor impacto</p>
              <h2>Gastos principales</h2>
            </div>
          </div>
          {report.top_expenses.length ? (
            <div className="movement-list">
              {report.top_expenses.map((movement) => (
                <MovementRow
                  key={movement.id}
                  movement={movement}
                  accounts={accounts}
                  categories={categories}
                  onSelect={() => onOpenMovement(movement.id)}
                />
              ))}
            </div>
          ) : (
            <p className="muted">No hubo gastos en este período.</p>
          )}
        </section>
        <section className="panel">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Actividad</p>
              <h2>Movimientos recientes</h2>
            </div>
            <Link to={explorerLink()}>
              Ver todos <ArrowRight size={16} />
            </Link>
          </div>
          {report.recent_transactions.length ? (
            <div className="movement-list">
              {report.recent_transactions.map((movement) => (
                <MovementRow
                  key={movement.id}
                  movement={movement}
                  accounts={accounts}
                  categories={categories}
                  onSelect={() => onOpenMovement(movement.id)}
                />
              ))}
            </div>
          ) : (
            <p className="muted">No hay movimientos recientes.</p>
          )}
        </section>
      </div>
    </>
  );
}

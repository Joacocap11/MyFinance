import { useEffect, useState } from "react";
import { Pressable, Switch, StyleSheet, Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { api } from "../src/api/client";
import type { Account, Currency } from "../src/api/types";
import { formatMoney } from "../src/lib/format";
import { initialScope, reportScopeQuery, selectAccountScope, selectCurrencyScope, toggleGrouped } from "../src/lib/scope";
import type { ScopeState } from "../src/lib/scope";
import { ScreenMessage } from "../src/ui/components";
import { ScrollableScreen } from "../src/ui/Screen";
import { colors, commonStyles, radii, spacing, typography } from "../src/ui/theme";

const CURRENCIES: Currency[] = ["UYU", "USD", "UI"];

function ScopeChips({ accounts, scope, onChange }: { accounts: Account[]; scope: ScopeState; onChange: (scope: ScopeState) => void }) {
  const active = accounts.filter(account => account.is_active);
  return <>
    <View style={styles.chips}>
      {scope.grouped
        ? CURRENCIES.map(value => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: scope.currency === value }} onPress={() => onChange(selectCurrencyScope(scope, value))} style={[styles.chip, scope.currency === value && styles.active]}><Text>{value}</Text></Pressable>)
        : active.map(account => <Pressable key={account.id} accessibilityRole="button" accessibilityState={{ selected: scope.accountId === account.id }} onPress={() => onChange(selectAccountScope(account))} style={[styles.chip, scope.accountId === account.id && styles.active]}><Text>{account.name} · {account.currency}</Text></Pressable>)}
    </View>
    <View style={styles.groupRow}>
      <Text style={typography.label}>Agrupar cuentas por moneda</Text>
      <Switch accessibilityLabel="Agrupar cuentas por moneda" value={scope.grouped} onValueChange={value => onChange(toggleGrouped(scope, value))} />
    </View>
  </>;
}

export default function Reports() {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const accounts = useQuery({ queryKey: ["accounts"], queryFn: api.accounts });
  const [scope, setScope] = useState<ScopeState | null>(null);
  useEffect(() => {
    if (!scope && accounts.data) setScope(initialScope(accounts.data));
  }, [accounts.data, scope]);
  const report = useQuery({
    queryKey: ["report", month, scope?.grouped, scope?.accountId, scope?.currency],
    queryFn: () => api.dashboard(month, reportScopeQuery(scope!)),
    enabled: Boolean(scope && (scope.grouped || scope.accountId)),
  });
  const history = useQuery({
    queryKey: ["history", scope?.grouped, scope?.accountId, scope?.currency],
    queryFn: () => api.history(12, reportScopeQuery(scope!)),
    enabled: Boolean(scope && (scope.grouped || scope.accountId)),
  });
  if (accounts.isPending || !scope) return <ScreenMessage title="Cargando reportes" />;
  if (accounts.isError) return <ScreenMessage title="No se pudieron cargar los reportes" detail="Reintentá cuando el servidor esté disponible." />;
  if (!accounts.data?.length) return <ScreenMessage title="Todavía no tenés cuentas" detail="Creá una cuenta para ver reportes." icon="wallet-outline" />;
  if (report.isPending || history.isPending) return <ScreenMessage title="Cargando reportes" />;
  if (report.isError || history.isError || !report.data || !history.data) return <ScreenMessage title="No se pudieron cargar los reportes" detail="Reintentá cuando el servidor esté disponible." />;
  const currency = scope.grouped ? scope.currency : (accounts.data.find(item => item.id === scope.accountId)?.currency ?? "UYU");
  const data = report.data; const moveMonth = (delta: number) => { const date = new Date(`${month}-15T12:00:00`); date.setMonth(date.getMonth() + delta); setMonth(date.toISOString().slice(0, 7)); };
  return <ScrollableScreen style={commonStyles.page} contentContainerStyle={styles.content}><Text style={typography.title}>Reportes</Text><Text style={typography.muted}>Análisis calculado por MyFinance.</Text>
    <ScopeChips accounts={accounts.data} scope={scope} onChange={setScope} />
    <View style={commonStyles.card}><View style={styles.month}><Pressable onPress={() => moveMonth(-1)}><Text style={styles.action}>‹</Text></Pressable><Text style={typography.heading}>{month}</Text><Pressable onPress={() => moveMonth(1)}><Text style={styles.action}>›</Text></Pressable></View><View style={styles.metrics}><Metric label="Ingresos" value={data.income} currency={currency} /><Metric label="Gastos" value={data.expenses} currency={currency} /><Metric label="Resultado" value={data.net} currency={currency} /></View></View><Text style={typography.heading}>Gastos por categoría</Text>{data.categories.length ? data.categories.map(item => <View style={styles.row} key={`${item.category_id}-${item.name}`}><Text style={styles.flex}>{item.name}</Text><Text style={styles.amount}>{formatMoney(item.amount, currency)}</Text></View>) : <Text style={typography.muted}>No hay gastos en este período.</Text>}<Text style={typography.heading}>Evolución histórica</Text>{history.data.months.map(item => <View style={styles.row} key={item.month}><Text style={styles.flex}>{item.month}</Text><Text style={styles.amount}>{formatMoney(item.net, currency)}</Text></View>)}</ScrollableScreen>;
}
function Metric({ label, value, currency }: { label: string; value: string; currency: Currency }) { return <View><Text style={typography.label}>{label}</Text><Text style={styles.metric}>{formatMoney(value, currency)}</Text></View>; }
const styles = StyleSheet.create({ content: { ...commonStyles.content, paddingBottom: spacing.xxl }, chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }, groupRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginTop: spacing.sm }, chip: { borderColor: colors.border, borderRadius: radii.pill, borderWidth: 1, paddingHorizontal: spacing.md, paddingVertical: spacing.sm }, active: { backgroundColor: colors.primarySoft, borderColor: colors.primary }, month: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" }, action: { color: colors.primary, fontSize: 28, fontWeight: "800", paddingHorizontal: spacing.md }, metrics: { flexDirection: "row", justifyContent: "space-between", marginTop: spacing.lg }, metric: { color: colors.ink, fontSize: 17, fontWeight: "800", marginTop: spacing.xs }, row: { alignItems: "center", backgroundColor: colors.surface, borderRadius: radii.md, flexDirection: "row", marginTop: spacing.sm, padding: spacing.md }, flex: { ...typography.body, flex: 1 }, amount: { ...typography.body, fontWeight: "800" } });
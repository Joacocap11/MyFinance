# Alcance financiero: cuenta individual vs. agrupación por moneda

## Comportamiento anterior

`GET /reports/monthly` y `GET /reports/history` siempre agregaban **todas las
cuentas activas e inactivas del usuario en una moneda dada** (`currency`
obligatorio). No existía ningún filtro por `account_id`. Lo que el usuario
percibía como "mi cuenta principal" era, en realidad, ya la suma de todas sus
cuentas en esa moneda — coincidía visualmente con una sola cuenta porque,
hasta ahora, cada usuario tenía una única cuenta por moneda en la práctica.
No había bug de cálculo: el comportamiento observado era consecuencia de los
datos existentes (una cuenta por moneda), no de un error en el filtrado.

## Comportamiento nuevo

- `account_id` (opcional): escopa el reporte a una sola cuenta (`Transaction.account_id
  == account_id`, lado origen únicamente). La respuesta usa la moneda real de
  esa cuenta.
- `currency` (opcional, comportamiento previo intacto): agrupa todas las
  cuentas del usuario en esa moneda, sin conversiones.
- Al menos uno de los dos debe estar presente o la API responde `422`. Si
  ambos están presentes y no coinciden, también `422`. `account_id` de una
  cuenta ajena o inexistente responde `404` (mismo mecanismo que el resto de
  la API vía `domain.get_or_404`, que ya filtra por `owner_id`).
- Clientes antiguos (APK previo) que solo envían `currency` siguen
  funcionando sin cambios: el parámetro no cambió de significado.
- Cuentas inactivas: siguen siendo consultables por `account_id` (lectura
  histórica), pero no aparecen en los selectores de alcance de Resumen/
  Histórico/Nuevo movimiento (solo cuentas activas).

## Transferencias y ahorro transferido

Los reportes solo cuentan filas con `kind IN (income, expense)` para ingresos/
gastos, y filas `transfer` con `purpose = savings` para "ahorro transferido".
El filtro de cuenta/moneda se aplica sobre `Transaction.account_id` (la cuenta
de origen), nunca sobre `destination_account_id`. Por eso:

- Una transferencia interna entre dos cuentas de un mismo usuario (incluso en
  modo agrupado por moneda, donde ambas cuentan al mismo "owner+currency") no
  se cuenta dos veces como ingreso ni como gasto: la cuenta destino no suma
  nada en absoluto por ese movimiento (ni ingreso ni ahorro); solo la cuenta
  origen registra el "ahorro transferido" saliente.
- Una transferencia entre monedas distintas preserva `amount` (origen) y
  `destination_amount` (destino) tal como están guardados; nunca se
  convierten ni se sugiere una cotización.
- Los ajustes de saldo (`balance_adjustments`) no entran en estos reportes en
  absoluto (solo afectan `account_balance`, usado en Saldo histórico y en el
  saldo de cuenta), así que nunca se cuentan como ingreso o gasto.

## Presupuesto mensual

`monthly_budgets` tiene clave primaria `(owner_id, currency)`: el presupuesto
siempre fue, y sigue siendo, por moneda — nunca por cuenta. No se introduce
un presupuesto por cuenta en esta actualización (no existía antes, y el
alcance pedido es solo integrar lo existente, no construir algo nuevo).

En el frontend web, cuando el alcance activo es una cuenta individual, el
panel de presupuesto:

- Muestra el monto de gasto de **esa cuenta** junto al presupuesto de **toda
  la moneda**, con un texto explícito: "Este presupuesto es por moneda:
  incluye todas tus cuentas en X, no solo <cuenta>."
- Oculta la barra de "% usado" en modo cuenta individual (sería engañosa:
  compara un subconjunto de gasto contra el total del presupuesto). La barra
  solo se muestra en modo agrupado, donde gasto y presupuesto son
  directamente comparables.

## API — ejemplos

```
GET /reports/monthly?month=2026-09&account_id=42
GET /reports/monthly?month=2026-09&currency=UYU
GET /reports/history?months=12&account_id=42
GET /reports/history?months=12&currency=USD
```

# Cambios de noviembre 2026: cuentas de dinero, números ↔ anuncios y sección Finanzas

Documento para personas y para agentes de IA que trabajen en este repositorio. Explica qué cambió, por qué, dónde está el código y qué reglas de negocio aplica cada parte.

- Fecha: 2026-11-28.
- Alcance: módulo de Anuncios (`engines/ads/`, `app/src/components/ads/`, `app/src/sections/Anuncios.tsx`), sección Números, sección nueva Finanzas y el puente en Rust (`app/src-tauri/src/ads.rs`).
- Ninguna tabla nueva se toca al sincronizar con Meta o con la hoja de pagos: los datos que crea el usuario no se pierden.

## Resumen en una línea por cambio

| # | Cambio | Para qué |
|---|---|---|
| 1 | Prefijo de flujo con varios valores separados por coma | Contar los pagos de varios productos (ej. `Bebidas, Navidad`) |
| 2 | Botones de país más visibles | Antes se veían opacos |
| 3 | Rendimiento como selector: Por cuenta / Por país / Por anuncio / Cuentas | Antes eran bloques apilados |
| 4 | Cuentas de dinero y asignación de anuncios a cuentas | Saber cuánto dinero entra a cada cuenta y si la que paga Meta alcanza |
| 5 | Números de WhatsApp ↔ anuncios | Ver qué anuncios llevan a cada número y cuántos mensajes le atribuye Meta |
| 6 | Sección Finanzas | Ingresos y gastos (servicios, gastos sueltos, publicidad) por día, semana o mes |
| 7 | Mejoras previas en pagos y gasto por hora | Orden correcto de la tabla de pagos, hora real del pago, campañas vivas sin gasto |

## 1. Prefijo de flujo con varios valores

- Archivo: `engines/ads/sheet.js` → `matchesFlow(flow, prefix)`.
- Antes: solo un prefijo. Con `Bebidas`, los pagos del flujo `Navidad - aporte` se leían de la hoja pero el reporte los descartaba.
- Ahora: `prefix` acepta una lista separada por comas. Se normaliza (minúsculas, sin tildes) y basta con que el flujo empiece por uno de ellos. Vacío = todos los flujos. Una coma sobrante no acepta todo.
- Configuración: campo "Prefijo de flujo" (`flowPrefix` en `config.json`). Valor recomendado hoy: `Bebidas, Navidad`.
- Regla operativa: al lanzar un producto nuevo en Leona, agrega su palabra a ese campo o sus pagos no cuentan.

## 2. Botones de país

- Archivo: `app/src/styles-phase5.css`, clase `.ads-chip`.
- Borde visible y texto legible sin seleccionar; seleccionado relleno con el color de acento (igual que la pestaña activa). La misma clase la usan otros filtros con botones (cuentas de Meta, decisiones, comprobantes), que también cambiaron de aspecto. El comportamiento no cambió.

## 3. Rendimiento como selector

- Archivo: `app/src/sections/Anuncios.tsx`.
- Una sola tarjeta "Rendimiento" con pestañas **Por cuenta | Por país | Por anuncio | Cuentas**.
- La última opción se recuerda en `localStorage` con la clave `ads.perfView` (dentro de try/catch). Por defecto: Por anuncio.
- "Por cuenta" (cuentas publicitarias de Meta) aparece siempre; antes se ocultaba con una sola cuenta.
- Gastos y Comprobantes siguen debajo, sin cambios.

## 4. Cuentas de dinero

### Problema que resuelve
La cuenta publicitaria de Meta se paga con una tarjeta colombiana, pero el dinero de otros países (por ejemplo México por Xpag) entra a otras cuentas. El usuario necesita saber cuánto entra a cada cuenta, por día, y si la cuenta que paga Meta recibe lo suficiente o hay que transferir.

### Dónde se usa
- Pestaña nueva **Anuncios** (entre Alertas y Configuración), componente `MoneyAccountsPanel.tsx` con el editor `MoneyAccountsEditor.tsx`:
  - Crear, editar y borrar cuentas: nombre (único sin importar mayúsculas), país (de los habilitados; la moneda sale de la configuración del país), saldo inicial, fecha de apertura (por defecto hoy) y la marca **Paga Meta** (solo una cuenta puede tenerla; marcarla en otra se la quita a la anterior).
  - Borrar una cuenta pide confirmación y desasigna sus anuncios, servicios y gastos.
  - Asignar cada anuncio a una cuenta (selector por fila) y "Asignar toda la campaña a". Los anuncios pausados o archivados se muestran con una casilla.
- Vista **Cuentas** dentro de Rendimiento (`MoneyAccountsView.tsx`).

### Reglas de cálculo (motor: `engines/ads/accounts.js`)
- **Un pago es ingreso** si cuenta como venta con la misma regla del reporte (`countsAsSale` en `report.js`: válido en la hoja o aceptado a mano, no rechazado, vigente) y pasa los filtros de prefijo de campaña y de flujo.
- **Anuncio del pago**: el `ad_id` de la hoja o el cambio manual (`comprobante_ad_overrides`). La cuenta es la asignada a ese anuncio; si no hay, va a **Sin cuenta** (nunca se pierde).
- **Moneda**: si el país del pago usa la misma moneda que la cuenta, se usa el valor original; si no, se pasa a pesos colombianos (COP) con la tasa del día y luego a la moneda de la cuenta. Si falta una tasa, la fila lo avisa.
- **Saldo estimado** = saldo inicial + ingresos desde la fecha de apertura − gastos asignados a la cuenta (sección 6) − gasto de Meta con IVA (solo la cuenta Paga Meta), todo desde la fecha de apertura hasta hoy. El saldo inicial es el del comienzo de la fecha de apertura: lo de ese día ya se suma o se resta.
- **Gasto de Meta con IVA** = `gasto * (1 + spendVatPct/100)`, de todas las cuentas publicitarias configuradas y de todos los países, porque una sola tarjeta paga todo.
- **Veredicto de cobertura** (rango elegido): gasto de Meta con IVA contra ingresos de la cuenta Paga Meta → "Alcanza para pagar Meta (sobran $X)" o "Faltan $X: transfiere desde otra cuenta". Muestra también lo que recibieron las otras cuentas, en COP.
- **Filtro de país**: solo limita qué cuentas se listan y el "Sin cuenta". La cobertura siempre usa todo.
- Detalle por día: al tocar una cuenta, cada día del rango con su ingreso (y gasto de Meta si es la que paga).

### Datos
- `money_accounts(id, name, country, opening_balance, opening_date, pays_meta, created_at, updated_at)`
- `ad_money_account(ad_id PRIMARY KEY, account_id)`

## 5. Números de WhatsApp ↔ anuncios

- Motor: `engines/ads/numbers.js`. App: `app/src/sections/Numeros.tsx`, `components/ads/NumberAdsPicker.tsx`, columna "Número" en la pestaña Anuncios.
- **Regla**: un número puede tener varios anuncios; un anuncio, un solo número (en Meta cada anuncio lleva a un único WhatsApp). La llave primaria `ad_id` lo garantiza. Asignar un anuncio que ya está en otro número lo mueve, después de una confirmación.
- **Llave del número**: la misma normalización del registro (`engines/warmup/registry.js`; `57` + 10 dígitos se guarda como los 10 dígitos). Se guarda por número, no por pod, así que renombrar o revincular un pod no rompe la asociación. Entre 7 y 15 dígitos.
- **Mensajes según Meta**: suma de `insights.mensajes` (conversaciones que Meta atribuye a los anuncios) en Hoy / 7 días / 30 días (por defecto 7). No son todos los mensajes que recibe el WhatsApp. También muestra el gasto con IVA de esos anuncios.
- Números que ya no están en el registro conservan sus anuncios y se muestran como "número no registrado".
- Datos: `ad_whatsapp_number(ad_id PRIMARY KEY, phone, updated_at)`.

## 6. Sección Finanzas

- Menú lateral, entre Anuncios y Agentes. Archivos: `app/src/sections/Finanzas.tsx`, `app/src/components/finance/*`, `app/src/lib/finance.ts`; motor `engines/ads/finance.js`.
- Controles comunes: periodo Día / Semana / Mes (semanas ISO, empiezan el lunes, zona horaria America/Bogota), rango de fechas (por defecto el mes actual) y cuenta (todas, una o "Sin cuenta").

| Pestaña | Contenido |
|---|---|
| Resumen | Ingresos, publicidad Meta, otros gastos y resultado; gastos por categoría (Meta aparte); tabla y gráfica por periodo; ingresos, gastos, neto y saldo por cuenta; veredicto de cobertura |
| Cuentas | Saldos estimados y el mismo editor de cuentas de la pestaña Anuncios (una sola fuente de datos) |
| Ingresos | Ingreso por cuenta y periodo, en la moneda de la cuenta y en COP, con fila "Sin cuenta" y gráfica |
| Gastos | Servicios y herramientas, gastos manuales y la línea automática de publicidad Meta |

### Gastos
- **Servicios y herramientas** (`finance_services`): nombre, categoría (Publicidad, Herramientas de IA, WhatsApp y automatización, Pagos y comisiones, Otros), valor, moneda, frecuencia (Único, Mensual, Anual), fecha de inicio, fecha de fin opcional, día de cobro, cuenta que paga, activo y notas.
  - Los cobros recurrentes **se calculan por periodo, no se guardan**. Nunca antes de la fecha de inicio. Si el día de cobro no existe en el mes (ej. 31), cae el último día del mes. Los anuales usan el mes de inicio y el día de cobro (un 29 de febrero pasa al 28 en años no bisiestos). Un servicio Único ignora la fecha de fin.
- **Gastos manuales** (`finance_expenses`): fecha, concepto, categoría, valor, moneda, cuenta que paga y notas.
- **Publicidad Meta**: línea automática de solo lectura, por día, con el gasto con IVA, cargada a la cuenta Paga Meta (o "Sin cuenta" si ninguna está marcada).
- Los gastos restan del saldo de su cuenta el día del cobro, convertidos con la tasa de ese día.

### Tasas de cambio
- `fx-refresh` ahora también trae las monedas que usan los servicios y gastos (`extraCurrencies` en `engines/ads/fx.js`).
- Nueva clave de configuración `financeRates`: tasas manuales a COP por moneda, en Gastos → Servicios → "Tasa a pesos de otras monedas".
- Orden de uso: tasa diaria guardada → tasa manual de Finanzas → tasa manual del país. Sin ninguna, el monto se marca con aviso y **no se suma** (no se inventa una tasa).

## 7. Cambios previos incluidos en esta entrega

- **Hora real del pago** (`engines/ads/hours.js`: `dayOfRegistered`, `hourOfPayment`): si un pago se registró en la hoja otro día distinto a su fecha, su hora se considera desconocida y la tabla lo indica ("registrado el D/M HH:mm", `app/src/lib/voucherTime.ts`).
- **Orden de la tabla de pagos** por fecha y hora o por valor, siempre numérico (`app/src/lib/voucherSort.ts`).
- **Campañas vivas sin gasto ni pagos** también aparecen en la tabla, marcadas como sin entrega (`engines/ads/report.js`, prueba `report-nodelivery.test.js`).
- Texto "Sin anuncio" pasa a "Sin campaña" en el monitor y los reportes.

## Comandos del motor nuevos

Todos pasan por `engines/ads/ads-api.js`. En Rust hay un solo comando de Tauri, `ads_money(command, payload)`, que solo acepta nombres que empiecen por `money-`, `number-` o `finance-`. Los errores vuelven en español.

| Comando | Entrada | Qué hace |
|---|---|---|
| `money-accounts` | — | Lista cuentas, anuncios (con su cuenta) y países habilitados |
| `money-account-save` | cuenta (con `id` para editar) | Crea o actualiza; valida nombre, país, saldo y fecha |
| `money-account-delete` | `id` | Borra y desasigna anuncios, servicios y gastos |
| `money-assign` | `adIds`, `accountId` o `null` | Asigna o desasigna hasta 5.000 anuncios |
| `money-report` | `from`, `to`, `country?` | Reporte de cuentas, Sin cuenta, cobertura y detalle diario |
| `number-ads` | `from`, `to` | Anuncios con su número, mensajes y gasto; totales por número |
| `number-assign` | `adIds`, `phone` | Asigna; devuelve los que se movieron |
| `number-clear` | `adIds` | Quita el número |
| `finance-report` | `from`, `to`, `period`, `accountId?` | Periodos, totales, categorías, cuentas, ingresos, gastos (con Meta), cobertura y listas |
| `finance-service-save` / `finance-service-delete` | servicio / `id` | Catálogo de servicios |
| `finance-expense-save` / `finance-expense-delete` | gasto / `id` | Gastos manuales |

## Tablas nuevas (SQLite, `ads/ads.db`)

Se crean con el patrón de migraciones de `engines/ads/store.js` y la sincronización no las modifica:

- `money_accounts`, `ad_money_account`
- `ad_whatsapp_number`
- `finance_services`, `finance_expenses`

## Cómo probar

1. Cerrar la app y abrirla: `cd app ; npm run tauri dev` (cambió la parte en Rust; el primer arranque tarda más).
2. Anuncios → pestaña **Anuncios**: crear cuentas, marcar la que paga Meta, asignar anuncios y números.
3. Anuncios → Resumen → Rendimiento → **Cuentas**.
4. **Números**: asociar anuncios y ver mensajes según Meta.
5. **Finanzas**: registrar servicios con su valor y frecuencia, y revisar Resumen, Ingresos y Gastos.

## Pruebas

- Motor: `node --test engines/ads/*.test.js engines/ads/monitor/*.test.js` → 597 pruebas en verde.
- App: `cd app && npm test` → 76 en verde; `npx tsc --noEmit` y `npm run build` sin errores.
- Rust: `cargo check` sin errores; `cargo test ads::` → 27 en verde.
- Conocido: una prueba suelta del motor y una de Rust fallaron una vez cada una y pasaron al repetir. No se identificó cuál; pendiente de investigar.

## Correcciones tras la revisión independiente

- **Montos con formato colombiano** (`app/src/lib/moneyInput.ts`, `parseMoneyInput`): "15.000" = 15000, "1.500.000" = 1500000, "4100,5" = 4100,5; los puntos agrupan miles y la coma es decimal. Se usa en saldos, gastos, servicios y tasas. Antes "15.000" se guardaba como 15.
- **Cuenta en otra moneda sin tasa**: el saldo sale como "sin tasa" en vez de un número equivocado.
- **Gastos en la misma moneda de la cuenta** se restan por su valor original, sin pasar por pesos.
- **"Asignar/Agregar toda la campaña"** solo toma los anuncios visibles; con los archivados ocultos el botón dice "los anuncios visibles".
- **Tasas manuales**: guardar una no borra las demás; dejarla vacía o en 0 la elimina.
- La fecha de "hoy" en Finanzas y Números se calcula en hora de Bogotá, como el motor.

## Límites y decisiones a recordar

- Los mensajes por número son los que Meta atribuye a los anuncios, no el total de mensajes del WhatsApp.
- La cuenta de un pago sale del anuncio asignado, no de la columna "Banco" de la hoja: esa columna muchas veces trae el banco del que paga.
- El gasto de cada país se muestra donde Meta dice que se gastó (no se reasigna por el nombre de la campaña). Se evaluó cambiarlo y se descartó a pedido del dueño.
- Sin tasa de cambio, el monto no se suma y se avisa.

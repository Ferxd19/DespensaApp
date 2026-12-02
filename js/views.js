import { SYNC_STATUS } from './config.js';
import {
  computeStoreStats,
  escapeHtml,
  formatCurrency,
  formatCurrencyCompact,
  formatMonthHeading,
  formatPriceRangeLabel,
  formatShortDate,
  getCurrentMonthKey,
  groupPurchasesByStore,
  resolvePriceRangeLabel,
  resolveStoreName,
} from './format.js';
import { renderIcon } from './icons.js';

const RECENT_PURCHASES_LIMIT = 5;
const PERCENT_MULTIPLIER = 100;

function renderSyncTag(estadoSync) {
  const isSynced = estadoSync === SYNC_STATUS.SYNCED;
  const statusClass = isSynced ? 'is-synced' : 'is-pending';
  const label = isSynced ? 'Sincronizada' : 'Pendiente';
  return `<span class="sync-tag ${statusClass}">${label}</span>`;
}

function buildPurchaseRowSubtitle(purchase) {
  const parts = [formatShortDate(purchase.fecha)];

  const productCount = Array.isArray(purchase.productos) ? purchase.productos.length : 0;
  if (productCount > 0) {
    parts.push(productCount === 1 ? '1 producto' : `${productCount} productos`);
  }

  const hasNote = typeof purchase.nota === 'string' && purchase.nota.trim().length > 0;
  if (hasNote) {
    parts.push('Nota');
  }

  return parts.join(' · ');
}

function renderPurchaseRow(purchase, stores, currency, locale) {
  const storeName = resolveStoreName(purchase, stores);
  const initial = (storeName.trim().charAt(0) || '?').toUpperCase();
  const formattedTotal = formatCurrency(purchase.total, currency, locale);
  const subtitle = buildPurchaseRowSubtitle(purchase);

  return `
    <div class="purchase-row" role="button" tabindex="0" data-action="open-purchase" data-id="${escapeHtml(purchase.id)}">
      <div class="avatar-box" aria-hidden="true">${escapeHtml(initial)}</div>
      <div class="flex-grow">
        <strong>${escapeHtml(storeName)}</strong>
        <small>${escapeHtml(subtitle)}</small>
      </div>
      <div class="row-meta">
        <strong>${escapeHtml(formattedTotal)}</strong>
        ${renderSyncTag(purchase.estadoSync)}
      </div>
    </div>
  `;
}

function buildBudgetStatus(monthSpent, budget, monthCount, config) {
  const { currency, locale, warningThresholdPercent, dangerThresholdPercent } = config;
  const safeBudget = Number(budget) > 0 ? Number(budget) : 0;
  const rawPercent = safeBudget > 0
    ? (monthSpent / safeBudget) * PERCENT_MULTIPLIER
    : (monthSpent > 0 ? PERCENT_MULTIPLIER : 0);
  const fillPercent = Math.min(Math.max(rawPercent, 0), PERCENT_MULTIPLIER);
  const isOver = rawPercent >= dangerThresholdPercent;
  const isWarning = !isOver && rawPercent >= warningThresholdPercent;

  if (isOver) {
    const exceededBy = Math.max(monthSpent - safeBudget, 0);
    const message = exceededBy > 0
      ? `Excediste tu presupuesto por ${formatCurrency(exceededBy, currency, locale)}`
      : 'Alcanzaste el 100% de tu presupuesto mensual';
    return {
      fillPercent,
      barClass: 'is-over',
      alertClass: 'is-over',
      icon: 'warn',
      message,
    };
  }

  if (isWarning) {
    return {
      fillPercent,
      barClass: 'is-warning',
      alertClass: 'is-warning',
      icon: 'warn',
      message: `Llevas ${Math.round(rawPercent)}% de tu presupuesto mensual`,
    };
  }

  const normalMessage = monthCount === 0
    ? 'Sin gastos registrados este mes'
    : `Vas dentro del presupuesto (${Math.round(rawPercent)}% usado)`;

  return {
    fillPercent,
    barClass: '',
    alertClass: '',
    icon: 'check',
    message: normalMessage,
  };
}

function matchesPriceRange(purchase, range) {
  if (!range) return true;
  const total = Number(purchase.total) || 0;
  if (range.min != null && total < range.min) return false;
  if (range.max != null) {
    // Los rangos integrados usan intervalo [min, max); los personalizados incluyen el máximo.
    const exceedsMax = range.inclusiveMax ? total > range.max : total >= range.max;
    if (exceedsMax) return false;
  }
  return true;
}

function renderCustomRangeBar(activeRange, currency, locale) {
  if (!activeRange?.isCustom) {
    return '';
  }

  const displayLabel = resolvePriceRangeLabel(activeRange, currency, locale);
  const boundsSummary = formatPriceRangeLabel(activeRange, currency, locale);
  const hasCustomName = typeof activeRange.label === 'string' && activeRange.label.trim().length > 0;
  const subtitle = hasCustomName ? boundsSummary : 'Filtro personalizado';

  return `
    <div class="custom-range-bar" role="region" aria-label="Acciones del filtro personalizado">
      <div class="custom-range-info">
        <strong>${escapeHtml(displayLabel)}</strong>
        <small>${escapeHtml(subtitle)}</small>
      </div>
      <div class="custom-range-actions">
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          data-action="edit-price-range"
          data-range-id="${escapeHtml(activeRange.id)}"
        >
          ${renderIcon('edit', 14)}
          <span>Editar</span>
        </button>
        <button
          type="button"
          class="btn btn-danger btn-sm"
          data-action="delete-price-range"
          data-range-id="${escapeHtml(activeRange.id)}"
        >
          ${renderIcon('trash', 14)}
          <span>Eliminar</span>
        </button>
      </div>
    </div>
  `;
}

export function renderHomeView(state) {
  const { config, budget, stores, purchases } = state;
  const { currency, locale, warningThresholdPercent } = config;
  const currentMonthKey = getCurrentMonthKey();

  const monthPurchases = purchases.filter(
    (purchase) => typeof purchase.fecha === 'string' && purchase.fecha.startsWith(currentMonthKey),
  );
  const monthSpent = monthPurchases.reduce((sum, purchase) => sum + (Number(purchase.total) || 0), 0);
  const safeBudget = Number(budget) > 0 ? Number(budget) : 0;
  const available = Math.max(safeBudget - monthSpent, 0);
  const budgetStatus = buildBudgetStatus(monthSpent, safeBudget, monthPurchases.length, config);

  const recentPurchases = purchases.slice(0, RECENT_PURCHASES_LIMIT);
  const recentHtml = recentPurchases.length > 0
    ? recentPurchases.map((purchase) => renderPurchaseRow(purchase, stores, currency, locale)).join('')
    : '<p class="empty-state">Aún no tienes compras registradas. Toca «Registrar compra» para comenzar.</p>';

  return `
    <h1>Tu despensa de un vistazo</h1>
    <div class="grid-two-col">
      <section class="hero-card" aria-label="Presupuesto del mes">
        <div class="hero-top">
          <span>Presupuesto · ${escapeHtml(formatMonthHeading(currentMonthKey))}</span>
          <button type="button" class="icon-btn-ghost" data-action="open-budget" aria-label="Editar presupuesto">
            ${renderIcon('edit', 16)}
          </button>
        </div>
        <small>Disponible</small>
        <div class="hero-amount">${escapeHtml(formatCurrency(available, currency, locale))}</div>
        <p class="hero-sub">
          Gastado ${escapeHtml(formatCurrency(monthSpent, currency, locale))} de ${escapeHtml(formatCurrency(safeBudget, currency, locale))}
        </p>
        <div class="budget-bar ${budgetStatus.barClass}">
          <span class="budget-bar-fill" style="width: ${budgetStatus.fillPercent.toFixed(1)}%"></span>
          <span class="budget-threshold" style="left: ${Number(warningThresholdPercent)}%" aria-hidden="true"></span>
        </div>
        <div class="budget-alert ${budgetStatus.alertClass}">
          ${renderIcon(budgetStatus.icon, 16)}
          <span>${escapeHtml(budgetStatus.message)}</span>
        </div>
        <button type="button" class="hero-cta" data-action="new-purchase">
          ${renderIcon('plus', 18)}
          <span>Registrar compra</span>
        </button>
      </section>

      <section class="card">
        <div class="section-header">
          <h2>Últimas compras</h2>
          <button type="button" class="link-action" data-action="go-tab" data-tab="history">Ver todo</button>
        </div>
        ${recentHtml}
      </section>
    </div>
  `;
}

export function renderHistoryView(state) {
  const { config, stores, purchases, filters, customPriceRanges = [] } = state;
  const { currency, locale, priceRanges } = config;
  const allRanges = [...priceRanges, ...customPriceRanges];
  const selectedStoreId = filters?.storeId || '';
  const selectedRangeId = filters?.rangeId || '';

  const activeRange = allRanges.find((range) => range.id === selectedRangeId) || allRanges[0] || null;
  const filteredPurchases = purchases.filter((purchase) => {
    if (selectedStoreId && purchase.tiendaId !== selectedStoreId) return false;
    return matchesPriceRange(purchase, activeRange);
  });

  const storeOptionsHtml = stores
    .map((store) => `
      <option value="${escapeHtml(store.id)}" ${store.id === selectedStoreId ? 'selected' : ''}>
        ${escapeHtml(store.nombre)}
      </option>
    `)
    .join('');

  const rangeChipsHtml = allRanges
    .map((range) => {
      const isActive = range.id === (activeRange ? activeRange.id : '');
      const chipLabel = resolvePriceRangeLabel(range, currency, locale);
      return `
        <button
          type="button"
          class="chip ${isActive ? 'is-active' : ''}"
          data-action="filter-range"
          data-range-id="${escapeHtml(range.id)}"
          aria-pressed="${isActive ? 'true' : 'false'}"
        >
          ${escapeHtml(chipLabel)}
        </button>
      `;
    })
    .join('');

  const addRangeChipHtml = `
    <button
      type="button"
      class="chip chip-add"
      data-action="new-price-range"
      aria-label="Crear filtro de precio personalizado"
    >
      ${renderIcon('plus', 14)}
      <span>Nuevo</span>
    </button>
  `;

  const customRangeBarHtml = renderCustomRangeBar(activeRange, currency, locale);

  const selectedStore = selectedStoreId ? stores.find((store) => store.id === selectedStoreId) : null;
  let storeSummaryHtml = '';
  if (selectedStore) {
    const storeStats = computeStoreStats(selectedStore.id, purchases);
    const visitsLabel = storeStats.visits === 1 ? '1 visita' : `${storeStats.visits} visitas`;
    storeSummaryHtml = `
      <section class="card store-summary-bar">
        <div class="avatar-box" aria-hidden="true">${renderIcon('store', 20)}</div>
        <div class="flex-grow">
          <strong>${escapeHtml(selectedStore.nombre)}</strong>
          <small>${escapeHtml(visitsLabel)} · Ticket promedio ${escapeHtml(formatCurrency(storeStats.average, currency, locale))}</small>
        </div>
      </section>
    `;
  }

  const subtotal = filteredPurchases.reduce((sum, purchase) => sum + (Number(purchase.total) || 0), 0);
  const countLabel = filteredPurchases.length === 1 ? '1 compra' : `${filteredPurchases.length} compras`;
  const emptyText = purchases.length === 0
    ? 'Aún no tienes compras registradas.'
    : 'Ninguna compra coincide con los filtros seleccionados.';

  const listHtml = filteredPurchases.length > 0
    ? filteredPurchases.map((purchase) => renderPurchaseRow(purchase, stores, currency, locale)).join('')
    : `<p class="empty-state">${emptyText}</p>`;

  return `
    <h1>Historial de compras</h1>
    <section class="card">
      <label class="form-label" for="filter-store" style="margin-top:0">Filtrar por tienda</label>
      <select class="form-field" id="filter-store">
        <option value="">Todas las tiendas</option>
        ${storeOptionsHtml}
      </select>
      <div class="chips-row" role="group" aria-label="Filtrar por monto">
        ${rangeChipsHtml}
        ${addRangeChipHtml}
      </div>
      ${customRangeBarHtml}
    </section>
    ${storeSummaryHtml}
    <section class="card">
      <div class="section-header">
        <h2>Resultados</h2>
        <small>${escapeHtml(countLabel)} · ${escapeHtml(formatCurrency(subtotal, currency, locale))}</small>
      </div>
      ${listHtml}
    </section>
  `;
}

export function renderStoresView(state) {
  const { config, stores, purchases } = state;
  const { currency, locale } = config;

  const headerHtml = `
    <div class="section-header">
      <h1>Tiendas</h1>
      <button type="button" class="btn btn-primary" data-action="new-store">
        ${renderIcon('plus', 18)}
        <span>Agregar</span>
      </button>
    </div>
  `;

  if (stores.length === 0) {
    return `
      ${headerHtml}
      <section class="card">
        <p class="empty-state">No tienes tiendas guardadas todavía. Agrega una para organizar tus compras.</p>
      </section>
    `;
  }

  const cardsHtml = stores
    .map((store) => {
      const stats = computeStoreStats(store.id, purchases);
      return `
        <article class="card">
          <div class="store-header">
            <div class="avatar-box" aria-hidden="true">${renderIcon('store', 20)}</div>
            <div class="flex-grow">
              <h3>${escapeHtml(store.nombre)}</h3>
            </div>
          </div>
          <div class="store-metrics">
            <div>
              <small>Visitas</small>
              <strong>${stats.visits}</strong>
            </div>
            <div>
              <small>Ticket promedio</small>
              <strong>${escapeHtml(formatCurrencyCompact(stats.average, currency, locale))}</strong>
            </div>
          </div>
          <div class="actions-row">
            <button type="button" class="btn btn-secondary btn-sm" data-action="go-store-history" data-id="${escapeHtml(store.id)}">
              Ver compras
            </button>
            <button type="button" class="icon-btn" data-action="edit-store" data-id="${escapeHtml(store.id)}" aria-label="Editar ${escapeHtml(store.nombre)}">
              ${renderIcon('edit', 18)}
            </button>
            <button type="button" class="icon-btn" data-action="delete-store" data-id="${escapeHtml(store.id)}" aria-label="Eliminar ${escapeHtml(store.nombre)}">
              ${renderIcon('trash', 18)}
            </button>
          </div>
        </article>
      `;
    })
    .join('');

  return `
    ${headerHtml}
    <div class="stores-grid">${cardsHtml}</div>
  `;
}

export function renderSummaryView(state) {
  const { config, stores, purchases } = state;
  const { currency, locale } = config;
  const currentMonthKey = getCurrentMonthKey();

  const monthPurchases = purchases.filter(
    (purchase) => typeof purchase.fecha === 'string' && purchase.fecha.startsWith(currentMonthKey),
  );
  const monthSpent = monthPurchases.reduce((sum, purchase) => sum + (Number(purchase.total) || 0), 0);
  const totalSpent = purchases.reduce((sum, purchase) => sum + (Number(purchase.total) || 0), 0);
  const averageTicket = purchases.length > 0 ? totalSpent / purchases.length : 0;

  const storeGroups = groupPurchasesByStore(purchases, stores);
  const favoriteStore = storeGroups[0]?.name || '—';

  const monthlyChartHtml = purchases.length > 0
    ? '<div class="chart-box"><canvas id="chart-monthly" aria-label="Gráfica de gasto por mes"></canvas></div>'
    : '<p class="empty-state">Registra compras para ver tu gasto mensual.</p>';

  const storeChartHtml = purchases.length > 0
    ? '<div class="chart-box chart-box-tall"><canvas id="chart-by-store" aria-label="Gráfica de gasto por tienda"></canvas></div>'
    : '<p class="empty-state">Registra compras para comparar tus tiendas.</p>';

  const storeBreakdownHtml = storeGroups.length > 0
    ? storeGroups
      .map((item) => {
        const visitsLabel = item.visits === 1 ? '1 visita' : `${item.visits} visitas`;
        return `
          <div class="kv-row">
            <span>${escapeHtml(item.name)} (${escapeHtml(visitsLabel)})</span>
            <strong>${escapeHtml(formatCurrency(item.average, currency, locale))}</strong>
          </div>
        `;
      })
      .join('')
    : '<p class="empty-state">Registra compras para ver visitas y ticket promedio por tienda.</p>';

  return `
    <h1>Resumen</h1>
    <div class="stats-grid">
      <div class="card">
        <small>Gasto del mes</small>
        <strong>${escapeHtml(formatCurrencyCompact(monthSpent, currency, locale))}</strong>
      </div>
      <div class="card">
        <small>Compras del mes</small>
        <strong>${monthPurchases.length}</strong>
      </div>
      <div class="card">
        <small>Ticket promedio</small>
        <strong>${escapeHtml(formatCurrencyCompact(averageTicket, currency, locale))}</strong>
      </div>
      <div class="card">
        <small>Tienda favorita</small>
        <strong>${escapeHtml(favoriteStore)}</strong>
      </div>
    </div>

    <div class="grid-two-col">
      <section class="card">
        <h2>Gasto por mes</h2>
        ${monthlyChartHtml}
      </section>
      <section class="card">
        <h2>Gasto por tienda</h2>
        ${storeChartHtml}
      </section>
    </div>

    <section class="card">
      <h2>Visitas y ticket promedio</h2>
      ${storeBreakdownHtml}
    </section>
  `;
}

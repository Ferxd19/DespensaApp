import { destroySummaryCharts, renderSummaryCharts } from './charts.js';
import { loadAppConfig, SYNC_STATUS } from './config.js';
import {
  deletePurchase,
  deleteStore,
  generateId,
  getAllPurchases,
  getAllStores,
  getBudget,
  getCustomPriceRanges,
  saveBudget,
  saveCustomPriceRanges,
  savePurchase,
  saveStore,
} from './db.js';
import {
  getCurrentMonthKey,
  groupPurchasesByMonth,
  groupPurchasesByStore,
} from './format.js';
import { renderIcon } from './icons.js';
import { createModalManager } from './modals.js';
import { syncPendingData } from './sync.js';
import {
  renderHistoryView,
  renderHomeView,
  renderStoresView,
  renderSummaryView,
} from './views.js';

const TOAST_DURATION_MS = 2800;
const TOAST_EXIT_MS = 400;
const CUSTOM_PRICE_RANGE_ID_PREFIX = 'custom-';
const OFFLINE_BANNER_TEXT = 'Sin conexión. Tus compras se guardan en este dispositivo y se sincronizan al volver.';

const NAV_TABS = [
  { id: 'home', label: 'Inicio', icon: 'home' },
  { id: 'history', label: 'Historial', icon: 'list' },
  { id: 'stores', label: 'Tiendas', icon: 'store' },
  { id: 'summary', label: 'Resumen', icon: 'chart' },
];

const state = {
  tab: 'home',
  isOnline: navigator.onLine,
  isSyncing: false,
  config: null,
  budget: 0,
  stores: [],
  purchases: [],
  customPriceRanges: [],
  filters: {
    storeId: '',
    rangeId: '',
  },
};

const elements = {
  nav: document.getElementById('app-nav'),
  headerLogoMark: document.getElementById('header-logo-mark'),
  networkStatus: document.getElementById('network-status'),
  syncButton: document.getElementById('sync-button'),
  offlineBanner: document.getElementById('offline-banner'),
  viewContainer: document.getElementById('view-container'),
  fabNewPurchase: document.getElementById('fab-new-purchase'),
  modalOverlay: document.getElementById('modal-overlay'),
  modalSheet: document.getElementById('modal-sheet'),
  toastContainer: document.getElementById('toast-container'),
};

function showToast(message, variant = 'default') {
  const toast = document.createElement('div');
  toast.className = variant === 'warning' ? 'toast is-warning' : 'toast';

  const iconWrapper = document.createElement('span');
  iconWrapper.setAttribute('aria-hidden', 'true');
  iconWrapper.innerHTML = renderIcon(variant === 'warning' ? 'warn' : 'check', 17);

  const textNode = document.createElement('span');
  textNode.textContent = message;

  toast.append(iconWrapper, textNode);
  elements.toastContainer.appendChild(toast);

  window.setTimeout(() => {
    toast.classList.add('is-leaving');
    window.setTimeout(() => toast.remove(), TOAST_EXIT_MS);
  }, TOAST_DURATION_MS);
}

const modalManager = createModalManager({
  overlayEl: elements.modalOverlay,
  sheetEl: elements.modalSheet,
  onToast: showToast,
});

function renderStaticChrome() {
  elements.headerLogoMark.innerHTML = renderIcon('leaf', 20);
  elements.fabNewPurchase.innerHTML = `${renderIcon('plus', 20)}<span>Nueva compra</span>`;

  const navButtonsHtml = NAV_TABS
    .map((tab) => `
      <button type="button" data-action="go-tab" data-tab="${tab.id}">
        ${renderIcon(tab.icon, 20)}
        <span>${tab.label}</span>
      </button>
    `)
    .join('');

  elements.nav.innerHTML = `
    <div class="brand-logo nav-logo">
      <span class="brand-mark">${renderIcon('leaf', 20)}</span>
      Mi despensa
    </div>
    ${navButtonsHtml}
  `;
}

function updateNavActiveState() {
  const buttons = elements.nav.querySelectorAll('[data-action="go-tab"]');
  buttons.forEach((button) => {
    const isActive = button.dataset.tab === state.tab;
    button.classList.toggle('is-active', isActive);
    button.setAttribute('aria-current', isActive ? 'page' : 'false');
  });
}

function renderNetworkStatus() {
  elements.networkStatus.classList.toggle('is-offline', !state.isOnline);
  elements.networkStatus.innerHTML = state.isOnline
    ? `${renderIcon('wifi', 16)}<span>En línea</span>`
    : `${renderIcon('wifiOff', 16)}<span>Sin conexión</span>`;

  elements.offlineBanner.classList.toggle('is-visible', !state.isOnline);
  elements.offlineBanner.textContent = state.isOnline ? '' : OFFLINE_BANNER_TEXT;
}

function renderSyncButton() {
  const pendingCount = state.purchases.filter(
    (purchase) => purchase.estadoSync === SYNC_STATUS.PENDING,
  ).length;

  elements.syncButton.classList.toggle('is-syncing', state.isSyncing);
  elements.syncButton.disabled = state.isSyncing;

  const badgeClass = pendingCount === 0 ? 'sync-badge is-clean' : 'sync-badge';
  const badgeText = pendingCount === 0 ? '✓' : String(pendingCount);
  const buttonLabel = state.isSyncing ? 'Sincronizando…' : 'Sincronizar';

  elements.syncButton.innerHTML = `
    ${renderIcon('sync', 17)}
    <span class="sync-label">${buttonLabel}</span>
    <em class="${badgeClass}">${badgeText}</em>
  `;
}

function renderSummaryChartsFromState() {
  if (!state.config || state.purchases.length === 0) return;

  renderSummaryCharts({
    monthlyData: groupPurchasesByMonth(state.purchases),
    storeData: groupPurchasesByStore(state.purchases, state.stores),
    currentMonthKey: getCurrentMonthKey(),
    currency: state.config.currency,
    locale: state.config.locale,
  });
}

function renderCurrentView() {
  destroySummaryCharts();
  updateNavActiveState();

  const renderers = {
    home: renderHomeView,
    history: renderHistoryView,
    stores: renderStoresView,
    summary: renderSummaryView,
  };
  const renderView = renderers[state.tab] || renderHomeView;
  elements.viewContainer.innerHTML = renderView(state);

  if (state.tab === 'summary') {
    renderSummaryChartsFromState();
  }
}

function switchTab(nextTab) {
  if (!nextTab || !NAV_TABS.some((tab) => tab.id === nextTab)) return;
  state.tab = nextTab;
  renderCurrentView();
}

async function refreshDataFromDb() {
  const [stores, purchases] = await Promise.all([
    getAllStores(),
    getAllPurchases(),
  ]);
  state.stores = stores;
  state.purchases = purchases;
}

function openPurchaseForm(purchase = null) {
  modalManager.openPurchaseModal({
    purchase,
    stores: state.stores,
    currency: state.config?.currency,
    locale: state.config?.locale,
    onSave: async ({ purchaseData, newStoreName }) => {
      if (newStoreName) {
        const duplicateStore = state.stores.find(
          (store) => store.nombre.trim().toLowerCase() === newStoreName.toLowerCase(),
        );
        if (duplicateStore) {
          purchaseData.tiendaId = duplicateStore.id;
          purchaseData.tiendaNombre = duplicateStore.nombre;
        } else {
          const nowIso = new Date().toISOString();
          const createdStore = {
            id: generateId(),
            nombre: newStoreName,
            creadaEn: nowIso,
            actualizadaEn: nowIso,
          };
          await saveStore(createdStore);
          purchaseData.tiendaId = createdStore.id;
          purchaseData.tiendaNombre = createdStore.nombre;
        }
      }

      const record = {
        ...purchaseData,
        id: purchaseData.id || generateId(),
      };
      await savePurchase(record);
      await refreshDataFromDb();
      renderSyncButton();
      renderCurrentView();
      showToast(purchase ? 'Compra actualizada' : 'Compra guardada en este dispositivo');
    },
  });
}

function openPurchaseDetail(purchase) {
  modalManager.openPurchaseDetailModal({
    purchase,
    stores: state.stores,
    currency: state.config.currency,
    locale: state.config.locale,
    onEdit: (targetPurchase) => openPurchaseForm(targetPurchase),
    onDelete: (targetPurchase) => {
      modalManager.openConfirmDeleteModal({
        kind: 'purchase',
        onConfirm: async () => {
          await deletePurchase(targetPurchase.id);
          await refreshDataFromDb();
          renderSyncButton();
          renderCurrentView();
          showToast('Compra eliminada');
        },
      });
    },
  });
}

function openStoreForm(store = null) {
  modalManager.openStoreModal({
    store,
    onSave: async (name) => {
      const normalized = name.toLowerCase();
      const duplicate = state.stores.find(
        (existing) => existing.id !== store?.id && existing.nombre.trim().toLowerCase() === normalized,
      );
      if (duplicate) {
        showToast('Ya existe una tienda con ese nombre', 'warning');
        return false;
      }

      const nowIso = new Date().toISOString();
      const storeRecord = {
        id: store?.id || generateId(),
        nombre: name,
        creadaEn: store?.creadaEn || nowIso,
        actualizadaEn: nowIso,
      };
      await saveStore(storeRecord);
      state.stores = await getAllStores();
      renderCurrentView();
      showToast(store ? 'Tienda actualizada' : 'Tienda agregada');
      return true;
    },
  });
}

function openDeleteStoreConfirm(store) {
  modalManager.openConfirmDeleteModal({
    kind: 'store',
    onConfirm: async () => {
      await deleteStore(store.id);
      state.stores = await getAllStores();
      if (state.filters.storeId === store.id) {
        state.filters.storeId = '';
      }
      renderCurrentView();
      showToast('Tienda eliminada');
    },
  });
}

function openBudgetEditor() {
  modalManager.openBudgetModal({
    currentBudget: state.budget,
    presets: state.config.budgetPresets,
    currency: state.config.currency,
    locale: state.config.locale,
    onSave: async (amount) => {
      await saveBudget(amount);
      state.budget = amount;
      renderCurrentView();
      showToast('Presupuesto actualizado');
    },
  });
}

function findCustomPriceRange(rangeId) {
  return state.customPriceRanges.find((item) => item.id === rangeId) || null;
}

function openDeletePriceRangeConfirm(range) {
  modalManager.openConfirmDeleteModal({
    kind: 'priceRange',
    onConfirm: async () => {
      const nextRanges = state.customPriceRanges.filter((item) => item.id !== range.id);
      state.customPriceRanges = await saveCustomPriceRanges(nextRanges);
      if (state.filters.rangeId === range.id) {
        state.filters.rangeId = '';
      }
      renderCurrentView();
      showToast('Filtro eliminado');
    },
  });
}

function openPriceRangeForm(range = null) {
  modalManager.openPriceRangeModal({
    range,
    currency: state.config.currency,
    locale: state.config.locale,
    onSave: async ({ min, max, label }) => {
      const isEditing = Boolean(range);
      const record = {
        id: isEditing ? range.id : `${CUSTOM_PRICE_RANGE_ID_PREFIX}${generateId()}`,
        label,
        min,
        max,
        isCustom: true,
        inclusiveMax: true,
      };

      const nextRanges = isEditing
        ? state.customPriceRanges.map((item) => (item.id === range.id ? record : item))
        : [...state.customPriceRanges, record];

      state.customPriceRanges = await saveCustomPriceRanges(nextRanges);
      state.filters.rangeId = record.id;
      renderCurrentView();
      showToast(isEditing ? 'Filtro actualizado' : 'Filtro guardado');
    },
    onDelete: range ? (targetRange) => openDeletePriceRangeConfirm(targetRange) : null,
  });
}

async function handleSyncClick() {
  if (state.isSyncing) return;

  if (!navigator.onLine) {
    state.isOnline = false;
    renderNetworkStatus();
    showToast('Sin conexión, no se puede sincronizar', 'warning');
    return;
  }

  state.isSyncing = true;
  renderSyncButton();

  try {
    const result = await syncPendingData();
    if (!result.ok && result.reason === 'offline') {
      state.isOnline = false;
      renderNetworkStatus();
      showToast('Sin conexión, no se puede sincronizar', 'warning');
      return;
    }

    if (result.reason === 'nothing-pending') {
      showToast('Todo está sincronizado');
      return;
    }

    if (result.reason === 'synced') {
      state.purchases = await getAllPurchases();
      renderCurrentView();
      const countText = result.syncedCount === 1
        ? '1 compra sincronizada'
        : `${result.syncedCount} compras sincronizadas`;
      showToast(countText);
    }
  } catch (error) {
    console.error('Error al sincronizar compras:', error);
    showToast('No se pudo completar la sincronización', 'warning');
  } finally {
    state.isSyncing = false;
    renderSyncButton();
  }
}

function handleViewAction(actionEl) {
  const action = actionEl.dataset.action;
  const targetId = actionEl.dataset.id || '';

  switch (action) {
    case 'open-budget':
      openBudgetEditor();
      break;
    case 'new-purchase':
      openPurchaseForm(null);
      break;
    case 'go-tab':
      switchTab(actionEl.dataset.tab);
      break;
    case 'open-purchase': {
      const purchase = state.purchases.find((item) => item.id === targetId);
      if (purchase) openPurchaseDetail(purchase);
      break;
    }
    case 'filter-range':
      state.filters.rangeId = actionEl.dataset.rangeId || '';
      renderCurrentView();
      break;
    case 'new-price-range':
      openPriceRangeForm(null);
      break;
    case 'edit-price-range': {
      const customRange = findCustomPriceRange(actionEl.dataset.rangeId || '');
      if (customRange) openPriceRangeForm(customRange);
      break;
    }
    case 'delete-price-range': {
      const customRange = findCustomPriceRange(actionEl.dataset.rangeId || '');
      if (customRange) openDeletePriceRangeConfirm(customRange);
      break;
    }
    case 'new-store':
      openStoreForm(null);
      break;
    case 'edit-store': {
      const store = state.stores.find((item) => item.id === targetId);
      if (store) openStoreForm(store);
      break;
    }
    case 'delete-store': {
      const store = state.stores.find((item) => item.id === targetId);
      if (store) openDeleteStoreConfirm(store);
      break;
    }
    case 'go-store-history':
      state.filters.storeId = targetId;
      state.filters.rangeId = '';
      switchTab('history');
      break;
    default:
      break;
  }
}

function bindEvents() {
  elements.nav.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="go-tab"]');
    if (button) {
      switchTab(button.dataset.tab);
    }
  });

  elements.fabNewPurchase.addEventListener('click', () => openPurchaseForm(null));
  elements.syncButton.addEventListener('click', handleSyncClick);

  elements.viewContainer.addEventListener('click', (event) => {
    const actionEl = event.target.closest('[data-action]');
    if (actionEl) {
      handleViewAction(actionEl);
    }
  });

  elements.viewContainer.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const rowEl = event.target.closest('.purchase-row[data-action="open-purchase"]');
    if (!rowEl) return;
    event.preventDefault();
    handleViewAction(rowEl);
  });

  elements.viewContainer.addEventListener('change', (event) => {
    if (event.target.id !== 'filter-store') return;
    state.filters.storeId = event.target.value;
    renderCurrentView();
  });

  elements.modalOverlay.addEventListener('click', (event) => {
    if (event.target === elements.modalOverlay) {
      modalManager.close();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && elements.modalOverlay.classList.contains('is-open')) {
      modalManager.close();
    }
  });

  window.addEventListener('online', () => {
    state.isOnline = true;
    renderNetworkStatus();
    showToast('Conexión restablecida');
  });

  window.addEventListener('offline', () => {
    state.isOnline = false;
    renderNetworkStatus();
    showToast('Sin conexión. Modo local activo', 'warning');
  });

  const darkMediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
  darkMediaQuery.addEventListener('change', () => {
    if (state.tab === 'summary') {
      renderSummaryChartsFromState();
    }
  });
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    await navigator.serviceWorker.register('./sw.js');
  } catch (error) {
    console.warn('No se pudo registrar el Service Worker:', error);
  }
}

async function initApp() {
  renderStaticChrome();
  renderNetworkStatus();
  renderSyncButton();
  bindEvents();
  registerServiceWorker();

  try {
    state.config = await loadAppConfig();
    const [budget, stores, purchases, customPriceRanges] = await Promise.all([
      getBudget(state.config.defaultBudget),
      getAllStores(),
      getAllPurchases(),
      getCustomPriceRanges(),
    ]);
    state.budget = budget;
    state.stores = stores;
    state.purchases = purchases;
    state.customPriceRanges = customPriceRanges;
    renderSyncButton();
    renderCurrentView();
  } catch (error) {
    console.error('Error al inicializar Mi despensa:', error);
    showToast('No se pudieron cargar los datos locales', 'warning');
  }
}

initApp();

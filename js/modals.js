import { createTicketCamera } from './camera.js';
import { SYNC_STATUS } from './config.js';
import {
  escapeHtml,
  formatCurrency,
  formatCurrencyCompact,
  formatLongDate,
  formatMonthHeading,
  formatSyncDateTime,
  getCurrentMonthKey,
  getTodayIso,
  resolveStoreName,
} from './format.js';
import { renderIcon } from './icons.js';

const NEW_STORE_OPTION_VALUE = '__new__';
const CENTS_SCALE = 100;

export function createModalManager({ overlayEl, sheetEl, onToast }) {
  let activeCamera = null;
  let detailPhotoUrl = null;

  function cleanupResources() {
    if (activeCamera) {
      activeCamera.destroy();
      activeCamera = null;
    }
    if (detailPhotoUrl) {
      URL.revokeObjectURL(detailPhotoUrl);
      detailPhotoUrl = null;
    }
  }

  function close() {
    cleanupResources();
    overlayEl.classList.remove('is-open');
    overlayEl.setAttribute('aria-hidden', 'true');
    sheetEl.innerHTML = '';
  }

  function openSheet(title, bodyHtml) {
    cleanupResources();
    sheetEl.setAttribute('aria-labelledby', 'modal-title');
    sheetEl.innerHTML = `
      <div class="sheet-handle" aria-hidden="true"></div>
      <div class="modal-header">
        <h2 id="modal-title">${escapeHtml(title)}</h2>
        <button type="button" class="icon-btn" data-modal-close aria-label="Cerrar">
          ${renderIcon('close', 18)}
        </button>
      </div>
      ${bodyHtml}
    `;

    const closeBtn = sheetEl.querySelector('[data-modal-close]');
    if (closeBtn) {
      closeBtn.addEventListener('click', close);
    }

    overlayEl.classList.add('is-open');
    overlayEl.setAttribute('aria-hidden', 'false');
  }

  function buildStoreOptionsHtml(stores, purchase) {
    const selectedId = purchase?.tiendaId || '';
    const storeExists = Boolean(selectedId && stores.some((store) => store.id === selectedId));

    const placeholder = `<option value="" ${!selectedId ? 'selected' : ''}>Selecciona una tienda…</option>`;
    const deletedFallback = !storeExists && purchase?.tiendaNombre
      ? `<option value="${escapeHtml(selectedId)}" selected>${escapeHtml(purchase.tiendaNombre)}</option>`
      : '';

    const savedOptions = stores
      .map((store) => `
        <option value="${escapeHtml(store.id)}" ${store.id === selectedId ? 'selected' : ''}>
          ${escapeHtml(store.nombre)}
        </option>
      `)
      .join('');

    return `${placeholder}${deletedFallback}${savedOptions}<option value="${NEW_STORE_OPTION_VALUE}">＋ Agregar nueva…</option>`;
  }

  function openPurchaseModal({ purchase = null, stores = [], onSave }) {
    const isEditing = Boolean(purchase);
    const title = isEditing ? 'Editar compra' : 'Nueva compra';
    const defaultTotal = purchase?.total != null ? String(purchase.total) : '';
    const defaultDate = purchase?.fecha || getTodayIso();

    openSheet(title, `
      <form id="purchase-form" novalidate>
        <div id="ticket-camera-slot"></div>

        <label class="form-label" for="purchase-total">Total</label>
        <input
          class="form-field"
          id="purchase-total"
          type="number"
          inputmode="decimal"
          step="0.01"
          min="0.01"
          placeholder="0.00"
          value="${escapeHtml(defaultTotal)}"
          required
        >

        <label class="form-label" for="purchase-date">Fecha</label>
        <input
          class="form-field"
          id="purchase-date"
          type="date"
          value="${escapeHtml(defaultDate)}"
          required
        >

        <label class="form-label" for="purchase-store">Tienda</label>
        <select class="form-field" id="purchase-store" required>
          ${buildStoreOptionsHtml(stores, purchase)}
        </select>

        <div id="new-store-wrapper" hidden>
          <label class="form-label" for="new-store-name">Nombre de la nueva tienda</label>
          <input
            class="form-field"
            id="new-store-name"
            type="text"
            maxlength="60"
            placeholder="Ej. Mercado Central"
          >
        </div>

        <button type="submit" class="btn btn-primary btn-full" id="purchase-submit-btn">
          ${isEditing ? 'Guardar cambios' : 'Guardar compra'}
        </button>
      </form>
    `);

    const cameraSlot = sheetEl.querySelector('#ticket-camera-slot');
    activeCamera = createTicketCamera(cameraSlot, {
      initialBlob: purchase?.foto ?? null,
      onError: (message) => onToast(message, 'warning'),
    });

    const form = sheetEl.querySelector('#purchase-form');
    const totalInput = sheetEl.querySelector('#purchase-total');
    const dateInput = sheetEl.querySelector('#purchase-date');
    const storeSelect = sheetEl.querySelector('#purchase-store');
    const newStoreWrapper = sheetEl.querySelector('#new-store-wrapper');
    const newStoreInput = sheetEl.querySelector('#new-store-name');
    const submitBtn = sheetEl.querySelector('#purchase-submit-btn');

    storeSelect.addEventListener('change', () => {
      const wantsNewStore = storeSelect.value === NEW_STORE_OPTION_VALUE;
      newStoreWrapper.hidden = !wantsNewStore;
      if (wantsNewStore) {
        newStoreInput.focus();
      }
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();

      const parsedTotal = Number.parseFloat(totalInput.value);
      if (!Number.isFinite(parsedTotal) || parsedTotal <= 0) {
        onToast('Ingresa un total mayor a 0', 'warning');
        totalInput.focus();
        return;
      }

      const fecha = dateInput.value.trim();
      if (!fecha) {
        onToast('Selecciona una fecha válida', 'warning');
        dateInput.focus();
        return;
      }

      const selectedStoreId = storeSelect.value;
      if (!selectedStoreId) {
        onToast('Selecciona una tienda', 'warning');
        storeSelect.focus();
        return;
      }

      const isCreatingStore = selectedStoreId === NEW_STORE_OPTION_VALUE;
      const newStoreName = isCreatingStore ? newStoreInput.value.trim() : null;
      if (isCreatingStore && !newStoreName) {
        onToast('Escribe el nombre de la nueva tienda', 'warning');
        newStoreInput.focus();
        return;
      }

      const selectedStore = stores.find((store) => store.id === selectedStoreId);
      const purchaseData = {
        ...(purchase || {}),
        foto: activeCamera ? activeCamera.getBlob() : (purchase?.foto ?? null),
        total: Math.round(parsedTotal * CENTS_SCALE) / CENTS_SCALE,
        fecha,
        tiendaId: isCreatingStore ? '' : selectedStoreId,
        tiendaNombre: isCreatingStore
          ? newStoreName
          : (selectedStore?.nombre || purchase?.tiendaNombre || ''),
        estadoSync: SYNC_STATUS.PENDING,
        fechaSync: null,
        actualizadaEn: new Date().toISOString(),
      };

      submitBtn.disabled = true;
      try {
        const result = await onSave({ purchaseData, newStoreName });
        if (result !== false) {
          close();
        }
      } catch (error) {
        console.error('Error al guardar la compra:', error);
        onToast('No se pudo guardar la compra', 'warning');
      } finally {
        submitBtn.disabled = false;
      }
    });
  }

  function openPurchaseDetailModal({ purchase, stores, currency, locale, onEdit, onDelete }) {
    const storeExists = stores.some((store) => store.id === purchase.tiendaId);
    const storeName = resolveStoreName(purchase, stores);
    const isSynced = purchase.estadoSync === SYNC_STATUS.SYNCED;
    const hasPhoto = purchase.foto instanceof Blob;

    const photoHtml = hasPhoto
      ? `
        <div class="photo-preview-box">
          <img class="ticket-photo" id="detail-ticket-photo" alt="Foto del ticket">
        </div>
      `
      : '<p class="empty-state">Esta compra no tiene foto del ticket</p>';

    const syncDateRow = isSynced && purchase.fechaSync
      ? `
        <div class="kv-row">
          <span>Sincronizada</span>
          <strong>${escapeHtml(formatSyncDateTime(purchase.fechaSync))}</strong>
        </div>
      `
      : '';

    const deletedStoreNote = !storeExists
      ? '<small class="text-muted" style="margin-top:10px">La tienda fue eliminada; se conserva su nombre.</small>'
      : '';

    openSheet('Detalle de compra', `
      ${photoHtml}
      <div class="kv-row">
        <span>Tienda</span>
        <strong>${escapeHtml(storeName)}</strong>
      </div>
      <div class="kv-row">
        <span>Fecha</span>
        <strong>${escapeHtml(formatLongDate(purchase.fecha))}</strong>
      </div>
      <div class="kv-row">
        <span>Total</span>
        <strong>${escapeHtml(formatCurrency(purchase.total, currency, locale))}</strong>
      </div>
      <div class="kv-row">
        <span>Estado</span>
        <span class="sync-tag ${isSynced ? 'is-synced' : 'is-pending'}">
          ${isSynced ? 'Sincronizada' : 'Pendiente'}
        </span>
      </div>
      ${syncDateRow}
      ${deletedStoreNote}
      <div class="actions-split">
        <button type="button" class="btn btn-secondary" data-detail-action="edit">
          ${renderIcon('edit', 16)}
          <span>Editar</span>
        </button>
        <button type="button" class="btn btn-danger" data-detail-action="delete">
          ${renderIcon('trash', 16)}
          <span>Eliminar</span>
        </button>
      </div>
    `);

    if (hasPhoto) {
      // Crear el Object URL después de openSheet evita que cleanupResources lo revoque al abrir.
      detailPhotoUrl = URL.createObjectURL(purchase.foto);
      const photoEl = sheetEl.querySelector('#detail-ticket-photo');
      if (photoEl) {
        photoEl.src = detailPhotoUrl;
      }
    }

    const editBtn = sheetEl.querySelector('[data-detail-action="edit"]');
    const deleteBtn = sheetEl.querySelector('[data-detail-action="delete"]');

    editBtn.addEventListener('click', () => onEdit(purchase));
    deleteBtn.addEventListener('click', () => onDelete(purchase));
  }

  function openStoreModal({ store = null, onSave }) {
    const isEditing = Boolean(store);
    const title = isEditing ? 'Editar tienda' : 'Nueva tienda';

    openSheet(title, `
      <form id="store-form" novalidate>
        <label class="form-label" for="store-name">Nombre de la tienda</label>
        <input
          class="form-field"
          id="store-name"
          type="text"
          maxlength="60"
          placeholder="Ej. Supermercado del Centro"
          value="${escapeHtml(store?.nombre || '')}"
          required
        >
        <button type="submit" class="btn btn-primary btn-full" id="store-submit-btn">
          ${isEditing ? 'Guardar cambios' : 'Agregar tienda'}
        </button>
      </form>
    `);

    const form = sheetEl.querySelector('#store-form');
    const nameInput = sheetEl.querySelector('#store-name');
    const submitBtn = sheetEl.querySelector('#store-submit-btn');
    nameInput.focus();

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const name = nameInput.value.trim();
      if (!name) {
        onToast('Escribe el nombre de la tienda', 'warning');
        nameInput.focus();
        return;
      }

      submitBtn.disabled = true;
      try {
        const result = await onSave(name);
        if (result !== false) {
          close();
        }
      } catch (error) {
        console.error('Error al guardar la tienda:', error);
        onToast('No se pudo guardar la tienda', 'warning');
      } finally {
        submitBtn.disabled = false;
      }
    });
  }

  function openBudgetModal({ currentBudget, presets = [], currency, locale, onSave }) {
    const monthLabel = formatMonthHeading(getCurrentMonthKey());
    const presetChipsHtml = presets
      .map((preset) => {
        const isActive = Number(currentBudget) === Number(preset);
        return `
          <button type="button" class="chip ${isActive ? 'is-active' : ''}" data-budget-preset="${Number(preset)}">
            ${escapeHtml(formatCurrencyCompact(preset, currency, locale))}
          </button>
        `;
      })
      .join('');

    openSheet('Presupuesto mensual', `
      <form id="budget-form" novalidate>
        <small>${escapeHtml(monthLabel)}</small>
        <label class="form-label" for="budget-amount">Monto límite</label>
        <input
          class="form-field"
          id="budget-amount"
          type="number"
          inputmode="decimal"
          step="0.01"
          min="1"
          value="${escapeHtml(String(currentBudget ?? ''))}"
          required
        >
        <div class="chips-row" role="group" aria-label="Montos sugeridos">
          ${presetChipsHtml}
        </div>
        <button type="submit" class="btn btn-primary btn-full" id="budget-submit-btn">
          Guardar presupuesto
        </button>
      </form>
    `);

    const form = sheetEl.querySelector('#budget-form');
    const amountInput = sheetEl.querySelector('#budget-amount');
    const submitBtn = sheetEl.querySelector('#budget-submit-btn');
    const presetButtons = Array.from(sheetEl.querySelectorAll('[data-budget-preset]'));

    function syncActiveChip() {
      const value = Number.parseFloat(amountInput.value);
      presetButtons.forEach((btn) => {
        const presetValue = Number(btn.dataset.budgetPreset);
        btn.classList.toggle('is-active', Number.isFinite(value) && value === presetValue);
      });
    }

    presetButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        amountInput.value = btn.dataset.budgetPreset;
        syncActiveChip();
      });
    });

    amountInput.addEventListener('input', syncActiveChip);

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const amount = Number.parseFloat(amountInput.value);
      if (!Number.isFinite(amount) || amount <= 0) {
        onToast('Ingresa un presupuesto mayor a 0', 'warning');
        amountInput.focus();
        return;
      }

      submitBtn.disabled = true;
      try {
        await onSave(Math.round(amount * CENTS_SCALE) / CENTS_SCALE);
        close();
      } catch (error) {
        console.error('Error al guardar el presupuesto:', error);
        onToast('No se pudo guardar el presupuesto', 'warning');
      } finally {
        submitBtn.disabled = false;
      }
    });
  }

  function openConfirmDeleteModal({ kind, onConfirm }) {
    const isStore = kind === 'store';
    const title = isStore ? 'Eliminar tienda' : 'Eliminar compra';
    const description = isStore
      ? 'La tienda se quitará de tu catálogo, pero tus compras anteriores conservarán su nombre.'
      : 'Esta compra y su foto se eliminarán permanentemente de este dispositivo.';

    openSheet(title, `
      <div class="confirm-box">
        <div class="confirm-icon" aria-hidden="true">
          ${renderIcon('trash', 28)}
        </div>
        <h3>¿Confirmar eliminación?</h3>
        <p>${escapeHtml(description)}</p>
      </div>
      <div class="actions-split">
        <button type="button" class="btn btn-secondary" data-confirm-cancel>Cancelar</button>
        <button type="button" class="btn btn-danger" data-confirm-accept>Eliminar</button>
      </div>
    `);

    const cancelBtn = sheetEl.querySelector('[data-confirm-cancel]');
    const acceptBtn = sheetEl.querySelector('[data-confirm-accept]');

    cancelBtn.addEventListener('click', close);
    acceptBtn.addEventListener('click', async () => {
      acceptBtn.disabled = true;
      try {
        await onConfirm();
        close();
      } catch (error) {
        console.error('Error al eliminar:', error);
        onToast('No se pudo completar la eliminación', 'warning');
        acceptBtn.disabled = false;
      }
    });
  }

  return {
    close,
    openPurchaseModal,
    openPurchaseDetailModal,
    openStoreModal,
    openBudgetModal,
    openConfirmDeleteModal,
  };
}

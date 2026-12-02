import { createTicketCamera } from './camera.js';
import { SYNC_STATUS } from './config.js';
import {
  escapeHtml,
  formatCurrency,
  formatCurrencyCompact,
  formatLongDate,
  formatMonthHeading,
  formatPriceRangeLabel,
  formatSyncDateTime,
  getCurrentMonthKey,
  getTodayIso,
  resolveStoreName,
} from './format.js';
import { renderIcon } from './icons.js';
import { createPurchaseExtras } from './purchase-extras.js';

const NEW_STORE_OPTION_VALUE = '__new__';
const CENTS_SCALE = 100;
const MAX_PRICE_RANGE_LABEL_LENGTH = 40;
const DEFAULT_RANGE_NAME_PLACEHOLDER = 'Ej. Compras rápidas';
const EMPTY_RANGE_PREVIEW_HINT = 'Deja mínimo o máximo vacío para crear un rango abierto.';

const DELETE_MODAL_COPY = Object.freeze({
  purchase: {
    title: 'Eliminar compra',
    description: 'Esta compra y su foto se eliminarán permanentemente de este dispositivo.',
  },
  store: {
    title: 'Eliminar tienda',
    description: 'La tienda se quitará de tu catálogo, pero tus compras anteriores conservarán su nombre.',
  },
  priceRange: {
    title: 'Eliminar filtro',
    description: 'Este filtro de precio personalizado se eliminará. Tus compras no se verán afectadas.',
  },
});

function parseRangeBoundInput(inputEl, fieldLabel) {
  if (inputEl.validity?.badInput) {
    return { ok: false, error: `Ingresa un ${fieldLabel} válido.`, focusEl: inputEl };
  }

  const rawText = inputEl.value.trim();
  if (!rawText) {
    return { ok: true, value: null };
  }

  const parsed = Number(rawText);
  if (!Number.isFinite(parsed)) {
    return { ok: false, error: `Ingresa un ${fieldLabel} válido.`, focusEl: inputEl };
  }

  if (parsed < 0) {
    return { ok: false, error: `El ${fieldLabel} no puede ser negativo.`, focusEl: inputEl };
  }

  const scaled = Math.round(parsed * CENTS_SCALE);
  if (!Number.isSafeInteger(scaled)) {
    return { ok: false, error: `Ingresa un ${fieldLabel} válido.`, focusEl: inputEl };
  }

  return { ok: true, value: scaled / CENTS_SCALE };
}

function validatePriceRangeInputs(minInput, maxInput) {
  const minResult = parseRangeBoundInput(minInput, 'monto mínimo');
  if (!minResult.ok) {
    return minResult;
  }

  const maxResult = parseRangeBoundInput(maxInput, 'monto máximo');
  if (!maxResult.ok) {
    return maxResult;
  }

  const min = minResult.value;
  const max = maxResult.value;

  if (min === null && max === null) {
    return {
      ok: false,
      error: 'Ingresa al menos un monto mínimo o máximo.',
      focusEl: minInput,
    };
  }

  if (max !== null && max <= 0) {
    return {
      ok: false,
      error: 'El monto máximo debe ser mayor a 0.',
      focusEl: maxInput,
    };
  }

  if (min !== null && max !== null && min > max) {
    return {
      ok: false,
      error: 'El monto mínimo no puede ser mayor al máximo.',
      focusEl: maxInput,
    };
  }

  return { ok: true, min, max };
}

function buildMismatchCopy(itemsTotalCents, ticketTotalCents, currency, locale) {
  const formattedItemsTotal = formatCurrency(itemsTotalCents / CENTS_SCALE, currency, locale);
  const formattedTicketTotal = formatCurrency(ticketTotalCents / CENTS_SCALE, currency, locale);
  const formattedDiff = formatCurrency(
    Math.abs(ticketTotalCents - itemsTotalCents) / CENTS_SCALE,
    currency,
    locale,
  );

  if (itemsTotalCents < ticketTotalCents) {
    return {
      title: 'Total de productos incompleto',
      body: `La suma de los productos (${formattedItemsTotal}) aún no alcanza el total del ticket (${formattedTicketTotal}). Faltan ${formattedDiff}. ¿Deseas continuar?`,
    };
  }

  return {
    title: 'Total de productos excede el ticket',
    body: `La suma de los productos (${formattedItemsTotal}) supera el total del ticket (${formattedTicketTotal}) por ${formattedDiff}. ¿Deseas continuar?`,
  };
}

function buildDetailProductsHtml(purchase, currency, locale) {
  if (!Array.isArray(purchase.productos) || purchase.productos.length === 0) {
    return '';
  }

  let itemsTotalCents = 0;
  const itemsHtml = purchase.productos
    .map((item) => {
      const itemCents = Math.round((Number(item?.precio) || 0) * CENTS_SCALE);
      itemsTotalCents += itemCents;
      const formattedPrice = formatCurrency(itemCents / CENTS_SCALE, currency, locale);
      return `
        <li class="detail-product-item">
          <span class="detail-product-name">${escapeHtml(item?.nombre || '')}</span>
          <strong class="detail-product-price">${escapeHtml(formattedPrice)}</strong>
        </li>
      `;
    })
    .join('');

  const ticketTotalCents = Math.round((Number(purchase.total) || 0) * CENTS_SCALE);
  const diffCents = itemsTotalCents - ticketTotalCents;
  const formattedItemsTotal = formatCurrency(itemsTotalCents / CENTS_SCALE, currency, locale);

  let diffHtml = '';
  if (diffCents < 0) {
    const formattedDiff = formatCurrency(Math.abs(diffCents) / CENTS_SCALE, currency, locale);
    diffHtml = `<small class="detail-products-diff is-warning">Faltan ${escapeHtml(formattedDiff)} respecto al total del ticket</small>`;
  } else if (diffCents > 0) {
    const formattedDiff = formatCurrency(diffCents / CENTS_SCALE, currency, locale);
    diffHtml = `<small class="detail-products-diff is-danger">Excede el total del ticket por ${escapeHtml(formattedDiff)}</small>`;
  }

  return `
    <section class="detail-section" aria-label="Productos de la compra">
      <div class="detail-section-header">Productos (${purchase.productos.length})</div>
      <ul class="detail-products-list">${itemsHtml}</ul>
      <div class="detail-products-subtotal">
        <span>Suma de productos</span>
        <strong>${escapeHtml(formattedItemsTotal)}</strong>
      </div>
      ${diffHtml}
    </section>
  `;
}

function buildDetailNoteHtml(purchase) {
  const trimmedNote = typeof purchase.nota === 'string' ? purchase.nota.trim() : '';
  if (!trimmedNote) {
    return '';
  }

  return `
    <section class="detail-section" aria-label="Nota de la compra">
      <div class="detail-section-header">Nota</div>
      <p class="detail-note-text">${escapeHtml(trimmedNote)}</p>
    </section>
  `;
}

export function createModalManager({ overlayEl, sheetEl, onToast }) {
  let activeCamera = null;
  let activeExtras = null;
  let activeNestedConfirm = null;
  let detailPhotoUrl = null;

  function dismissNestedConfirm() {
    if (!activeNestedConfirm) return;
    activeNestedConfirm.settle(false);
  }

  function cleanupResources() {
    dismissNestedConfirm();
    if (activeCamera) {
      activeCamera.destroy();
      activeCamera = null;
    }
    if (activeExtras) {
      activeExtras.destroy();
      activeExtras = null;
    }
    if (detailPhotoUrl) {
      URL.revokeObjectURL(detailPhotoUrl);
      detailPhotoUrl = null;
    }
  }

  function close() {
    if (activeNestedConfirm) {
      dismissNestedConfirm();
      return;
    }
    cleanupResources();
    overlayEl.classList.remove('is-open');
    overlayEl.setAttribute('aria-hidden', 'true');
    sheetEl.innerHTML = '';
  }

  function openMismatchConfirmDialog({ itemsTotalCents, ticketTotalCents, currency, locale }) {
    dismissNestedConfirm();
    const { title, body } = buildMismatchCopy(itemsTotalCents, ticketTotalCents, currency, locale);
    const previousFocusEl = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

    return new Promise((resolve) => {
      let settled = false;
      const nestedOverlay = document.createElement('div');
      nestedOverlay.className = 'nested-modal-overlay';
      nestedOverlay.setAttribute('role', 'presentation');
      nestedOverlay.innerHTML = `
        <div
          class="nested-modal-dialog"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="mismatch-dialog-title"
          aria-describedby="mismatch-dialog-body"
        >
          <div class="confirm-box">
            <div class="confirm-icon is-warning" aria-hidden="true">
              ${renderIcon('warn', 26)}
            </div>
            <h3 id="mismatch-dialog-title">${escapeHtml(title)}</h3>
            <p id="mismatch-dialog-body">${escapeHtml(body)}</p>
          </div>
          <div class="actions-split">
            <button type="button" class="btn btn-secondary" data-nested-cancel>No</button>
            <button type="button" class="btn btn-primary" data-nested-accept>Sí</button>
          </div>
        </div>
      `;

      function settle(confirmed) {
        if (settled) return;
        settled = true;
        if (activeNestedConfirm?.overlay === nestedOverlay) {
          activeNestedConfirm = null;
        }
        nestedOverlay.remove();
        overlayEl.inert = false;
        if (!confirmed && previousFocusEl && document.contains(previousFocusEl)) {
          previousFocusEl.focus();
        }
        resolve(Boolean(confirmed));
      }

      const cancelBtn = nestedOverlay.querySelector('[data-nested-cancel]');
      const acceptBtn = nestedOverlay.querySelector('[data-nested-accept]');

      nestedOverlay.addEventListener('click', (event) => {
        if (event.target === nestedOverlay) {
          settle(false);
        }
      });
      cancelBtn.addEventListener('click', () => settle(false));
      acceptBtn.addEventListener('click', () => settle(true));

      activeNestedConfirm = { overlay: nestedOverlay, settle };
      overlayEl.inert = true;
      document.body.appendChild(nestedOverlay);
      cancelBtn.focus();
    });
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

  function openPurchaseModal({ purchase = null, stores = [], currency, locale, onSave }) {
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

        <div id="purchase-extras-slot"></div>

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
    const extrasSlot = sheetEl.querySelector('#purchase-extras-slot');
    const submitBtn = sheetEl.querySelector('#purchase-submit-btn');

    function getTicketTotalCents() {
      const parsed = Number.parseFloat(totalInput.value);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        return 0;
      }
      const cents = Math.round(parsed * CENTS_SCALE);
      return Number.isSafeInteger(cents) && cents > 0 ? cents : 0;
    }

    activeExtras = createPurchaseExtras(extrasSlot, {
      initialProducts: Array.isArray(purchase?.productos) ? purchase.productos : [],
      initialNote: typeof purchase?.nota === 'string' ? purchase.nota : '',
      currency,
      locale,
      getTicketTotalCents,
    });

    totalInput.addEventListener('input', () => {
      activeExtras?.syncTicketTotal();
    });

    storeSelect.addEventListener('change', () => {
      const wantsNewStore = storeSelect.value === NEW_STORE_OPTION_VALUE;
      newStoreWrapper.hidden = !wantsNewStore;
      if (wantsNewStore) {
        newStoreInput.focus();
      }
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (activeNestedConfirm || submitBtn.disabled) return;

      if (activeCamera?.isProcessing()) {
        onToast('Espera un momento mientras se procesa la foto', 'warning');
        return;
      }

      const ticketTotalCents = getTicketTotalCents();
      if (ticketTotalCents <= 0) {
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

      const extrasResult = activeExtras
        ? activeExtras.validateAndCollect()
        : { ok: true, products: [], note: '', itemsTotalCents: 0 };

      if (!extrasResult.ok) {
        onToast(extrasResult.error, 'warning');
        extrasResult.focusEl?.focus();
        return;
      }

      if (extrasResult.products.length > 0 && extrasResult.itemsTotalCents !== ticketTotalCents) {
        const shouldContinue = await openMismatchConfirmDialog({
          itemsTotalCents: extrasResult.itemsTotalCents,
          ticketTotalCents,
          currency,
          locale,
        });
        if (!shouldContinue) {
          return;
        }
      }

      const selectedStore = stores.find((store) => store.id === selectedStoreId);
      const purchaseData = {
        ...(purchase || {}),
        foto: activeCamera ? activeCamera.getBlob() : (purchase?.foto ?? null),
        total: ticketTotalCents / CENTS_SCALE,
        fecha,
        tiendaId: isCreatingStore ? '' : selectedStoreId,
        tiendaNombre: isCreatingStore
          ? newStoreName
          : (selectedStore?.nombre || purchase?.tiendaNombre || ''),
        productos: extrasResult.products,
        nota: extrasResult.note,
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

    const productsHtml = buildDetailProductsHtml(purchase, currency, locale);
    const noteHtml = buildDetailNoteHtml(purchase);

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
      ${productsHtml}
      ${noteHtml}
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

  function openPriceRangeModal({ range = null, currency, locale, onSave, onDelete = null }) {
    const isEditing = Boolean(range);
    const title = isEditing ? 'Editar filtro de precio' : 'Nuevo filtro de precio';
    const defaultMin = range?.min != null ? String(range.min) : '';
    const defaultMax = range?.max != null ? String(range.max) : '';
    const defaultLabel = typeof range?.label === 'string' ? range.label : '';

    const actionsHtml = isEditing && typeof onDelete === 'function'
      ? `
        <div class="actions-split">
          <button type="button" class="btn btn-danger" id="price-range-delete-btn">
            ${renderIcon('trash', 16)}
            <span>Eliminar</span>
          </button>
          <button type="submit" class="btn btn-primary" id="price-range-submit-btn">
            Guardar cambios
          </button>
        </div>
      `
      : `
        <button type="submit" class="btn btn-primary btn-full" id="price-range-submit-btn">
          ${isEditing ? 'Guardar cambios' : 'Guardar filtro'}
        </button>
      `;

    openSheet(title, `
      <form id="price-range-form" novalidate>
        <div class="form-grid-two">
          <div>
            <label class="form-label" for="price-range-min">Monto mínimo (opcional)</label>
            <input
              class="form-field"
              id="price-range-min"
              type="number"
              inputmode="decimal"
              min="0"
              step="0.01"
              placeholder="Ej. 200"
              value="${escapeHtml(defaultMin)}"
            >
          </div>
          <div>
            <label class="form-label" for="price-range-max">Monto máximo (opcional)</label>
            <input
              class="form-field"
              id="price-range-max"
              type="number"
              inputmode="decimal"
              min="0"
              step="0.01"
              placeholder="Ej. 500"
              value="${escapeHtml(defaultMax)}"
            >
          </div>
        </div>

        <label class="form-label" for="price-range-label">Nombre (opcional)</label>
        <input
          class="form-field"
          id="price-range-label"
          type="text"
          maxlength="${MAX_PRICE_RANGE_LABEL_LENGTH}"
          placeholder="${escapeHtml(DEFAULT_RANGE_NAME_PLACEHOLDER)}"
          value="${escapeHtml(defaultLabel)}"
        >

        <small class="form-hint" id="price-range-preview"></small>
        <p class="form-error" id="price-range-error" role="alert" hidden></p>

        ${actionsHtml}
      </form>
    `);

    const form = sheetEl.querySelector('#price-range-form');
    const minInput = sheetEl.querySelector('#price-range-min');
    const maxInput = sheetEl.querySelector('#price-range-max');
    const labelInput = sheetEl.querySelector('#price-range-label');
    const previewEl = sheetEl.querySelector('#price-range-preview');
    const errorEl = sheetEl.querySelector('#price-range-error');
    const submitBtn = sheetEl.querySelector('#price-range-submit-btn');
    const deleteBtn = sheetEl.querySelector('#price-range-delete-btn');

    function clearError() {
      errorEl.hidden = true;
      errorEl.textContent = '';
    }

    function showError(message) {
      errorEl.textContent = message;
      errorEl.hidden = false;
    }

    function updatePreview() {
      const validation = validatePriceRangeInputs(minInput, maxInput);
      const autoLabel = validation.ok
        ? formatPriceRangeLabel({ min: validation.min, max: validation.max }, currency, locale)
        : '';

      labelInput.placeholder = autoLabel || DEFAULT_RANGE_NAME_PLACEHOLDER;

      if (!autoLabel) {
        previewEl.textContent = EMPTY_RANGE_PREVIEW_HINT;
        return;
      }

      const effectiveLabel = labelInput.value.trim() || autoLabel;
      previewEl.textContent = `Vista previa del chip: «${effectiveLabel}»`;
    }

    function handleFieldInput() {
      clearError();
      updatePreview();
    }

    minInput.addEventListener('input', handleFieldInput);
    maxInput.addEventListener('input', handleFieldInput);
    labelInput.addEventListener('input', handleFieldInput);

    if (deleteBtn) {
      deleteBtn.addEventListener('click', () => {
        if (submitBtn.disabled) return;
        onDelete(range);
      });
    }

    updatePreview();
    minInput.focus();

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (submitBtn.disabled) return;

      const validation = validatePriceRangeInputs(minInput, maxInput);
      if (!validation.ok) {
        showError(validation.error);
        validation.focusEl?.focus();
        return;
      }

      const label = labelInput.value.trim().slice(0, MAX_PRICE_RANGE_LABEL_LENGTH);
      submitBtn.disabled = true;
      try {
        const result = await onSave({
          min: validation.min,
          max: validation.max,
          label,
        });
        if (result !== false) {
          close();
        }
      } catch (error) {
        console.error('Error al guardar el filtro de precio:', error);
        onToast('No se pudo guardar el filtro', 'warning');
      } finally {
        submitBtn.disabled = false;
      }
    });
  }

  function openConfirmDeleteModal({ kind, onConfirm }) {
    const copy = DELETE_MODAL_COPY[kind] || DELETE_MODAL_COPY.purchase;

    openSheet(copy.title, `
      <div class="confirm-box">
        <div class="confirm-icon" aria-hidden="true">
          ${renderIcon('trash', 28)}
        </div>
        <h3>¿Confirmar eliminación?</h3>
        <p>${escapeHtml(copy.description)}</p>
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
    openPriceRangeModal,
    openConfirmDeleteModal,
  };
}

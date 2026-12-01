import { escapeHtml, formatCurrency } from './format.js';
import { renderIcon } from './icons.js';

const CENTS_SCALE = 100;
const MAX_PRODUCT_NAME_LENGTH = 80;
const MAX_NOTE_LENGTH = 300;
const ACTION_ICON_SIZE = 16;

const ERROR_MESSAGES = {
  missingName: 'Escribe el nombre de cada producto',
  invalidPrice: 'Ingresa un precio mayor a 0 para cada producto',
};

function parsePositiveCents(rawValue) {
  const parsed = Number.parseFloat(rawValue);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 0;
  }
  const cents = Math.round(parsed * CENTS_SCALE);
  return Number.isSafeInteger(cents) && cents > 0 ? cents : 0;
}

function normalizeInitialProducts(products) {
  if (!Array.isArray(products)) {
    return [];
  }

  return products
    .filter((item) => item && (typeof item.nombre === 'string' || item.precio != null))
    .map((item) => {
      const nombre = typeof item.nombre === 'string' ? item.nombre : '';
      const numericPrice = Number(item.precio);
      const precio = Number.isFinite(numericPrice) && numericPrice > 0 ? String(numericPrice) : '';
      return { nombre, precio };
    });
}

function buildSummaryComparison(itemsTotalCents, ticketTotalCents, currency, locale) {
  if (ticketTotalCents <= 0) {
    return { modifier: '', message: '' };
  }

  if (itemsTotalCents === ticketTotalCents) {
    return {
      modifier: 'is-match',
      message: 'Coincide con el total',
    };
  }

  const diffAmount = Math.abs(ticketTotalCents - itemsTotalCents) / CENTS_SCALE;
  const formattedDiff = formatCurrency(diffAmount, currency, locale);

  if (itemsTotalCents < ticketTotalCents) {
    return {
      modifier: 'is-under',
      message: `Faltan ${formattedDiff} para el total`,
    };
  }

  return {
    modifier: 'is-over',
    message: `Excede el total por ${formattedDiff}`,
  };
}

export function createPurchaseExtras(
  container,
  {
    initialProducts = [],
    initialNote = '',
    currency,
    locale,
    getTicketTotalCents = () => 0,
  } = {}
) {
  const seedProducts = normalizeInitialProducts(initialProducts);
  const seedNote = typeof initialNote === 'string' ? initialNote : '';

  let isDestroyed = false;
  let isProductsOpen = seedProducts.length > 0;
  let isNoteOpen = seedNote.trim().length > 0;

  container.innerHTML = `
    <div class="purchase-extras">
      <div class="extras-toggles" data-extras-toggles>
        <button type="button" class="btn btn-secondary btn-sm extras-toggle-btn" data-extra-open="products">
          ${renderIcon('list', ACTION_ICON_SIZE)}
          <span>+ Agregar productos</span>
        </button>
        <button type="button" class="btn btn-secondary btn-sm extras-toggle-btn" data-extra-open="note">
          ${renderIcon('note', ACTION_ICON_SIZE)}
          <span>+ Agregar nota</span>
        </button>
      </div>

      <section class="extras-section" data-extra-section="products" aria-label="Productos de la compra" hidden>
        <div class="extras-section-header">
          <span class="extras-section-title">Productos</span>
          <button type="button" class="extras-remove-btn" data-extra-close="products">Quitar lista</button>
        </div>
        <div class="product-rows-list" data-products-list></div>
        <button type="button" class="btn btn-secondary btn-sm extras-add-row-btn" data-add-product>
          ${renderIcon('plus', ACTION_ICON_SIZE)}
          <span>Agregar producto</span>
        </button>
        <div class="products-summary" data-products-summary aria-live="polite"></div>
      </section>

      <section class="extras-section" data-extra-section="note" aria-label="Nota de la compra" hidden>
        <div class="extras-section-header">
          <label class="extras-section-title" for="purchase-note-input">Nota</label>
          <button type="button" class="extras-remove-btn" data-extra-close="note">Quitar nota</button>
        </div>
        <textarea
          class="form-field purchase-note-input"
          id="purchase-note-input"
          maxlength="${MAX_NOTE_LENGTH}"
          rows="3"
          placeholder="Ej. Comprado para la reunión del sábado…"
        ></textarea>
        <small class="note-char-counter" data-note-counter>0 / ${MAX_NOTE_LENGTH}</small>
      </section>
    </div>
  `;

  const togglesWrapper = container.querySelector('[data-extras-toggles]');
  const openProductsBtn = container.querySelector('[data-extra-open="products"]');
  const openNoteBtn = container.querySelector('[data-extra-open="note"]');
  const productsSection = container.querySelector('[data-extra-section="products"]');
  const closeProductsBtn = container.querySelector('[data-extra-close="products"]');
  const productsListEl = container.querySelector('[data-products-list]');
  const addProductBtn = container.querySelector('[data-add-product]');
  const productsSummaryEl = container.querySelector('[data-products-summary]');
  const noteSection = container.querySelector('[data-extra-section="note"]');
  const closeNoteBtn = container.querySelector('[data-extra-close="note"]');
  const noteInput = container.querySelector('#purchase-note-input');
  const noteCounterEl = container.querySelector('[data-note-counter]');

  function syncSectionVisibility() {
    openProductsBtn.hidden = isProductsOpen;
    openNoteBtn.hidden = isNoteOpen;
    togglesWrapper.hidden = isProductsOpen && isNoteOpen;
    productsSection.hidden = !isProductsOpen;
    noteSection.hidden = !isNoteOpen;
  }

  function updateNoteCounter() {
    noteCounterEl.textContent = `${noteInput.value.length} / ${MAX_NOTE_LENGTH}`;
  }

  function computeLiveItemsTotalCents() {
    let totalCents = 0;
    const priceInputs = productsListEl.querySelectorAll('.product-price-input');
    for (const input of priceInputs) {
      totalCents += parsePositiveCents(input.value);
    }
    return totalCents;
  }

  function updateProductsSummary() {
    if (isDestroyed || !isProductsOpen) {
      return;
    }

    const itemsTotalCents = computeLiveItemsTotalCents();
    const rawTicketCents = typeof getTicketTotalCents === 'function' ? getTicketTotalCents() : 0;
    const ticketTotalCents = Number.isInteger(rawTicketCents) && rawTicketCents > 0 ? rawTicketCents : 0;

    const formattedItemsTotal = formatCurrency(itemsTotalCents / CENTS_SCALE, currency, locale);
    const comparison = buildSummaryComparison(itemsTotalCents, ticketTotalCents, currency, locale);

    productsSummaryEl.className = comparison.modifier
      ? `products-summary ${comparison.modifier}`
      : 'products-summary';

    const statusHtml = comparison.message
      ? `<span class="products-summary-status">${escapeHtml(comparison.message)}</span>`
      : '';

    productsSummaryEl.innerHTML = `
      <span class="products-summary-total">Suma de productos: ${escapeHtml(formattedItemsTotal)}</span>
      ${statusHtml}
    `;
  }

  function collapseProductsSection() {
    isProductsOpen = false;
    productsListEl.replaceChildren();
    syncSectionVisibility();
  }

  function appendProductRow({ nombre = '', precio = '', shouldFocus = false } = {}) {
    const rowEl = document.createElement('div');
    rowEl.className = 'product-row';
    rowEl.innerHTML = `
      <input
        type="text"
        class="form-field product-name-input"
        maxlength="${MAX_PRODUCT_NAME_LENGTH}"
        placeholder="Ej. Leche"
        aria-label="Nombre del producto"
      >
      <input
        type="number"
        class="form-field product-price-input"
        inputmode="decimal"
        step="0.01"
        min="0.01"
        placeholder="0.00"
        aria-label="Precio del producto"
      >
      <button type="button" class="icon-btn product-row-remove" aria-label="Quitar producto">
        ${renderIcon('close', ACTION_ICON_SIZE)}
      </button>
    `;

    const nameInput = rowEl.querySelector('.product-name-input');
    const priceInput = rowEl.querySelector('.product-price-input');
    const removeBtn = rowEl.querySelector('.product-row-remove');

    nameInput.value = nombre;
    priceInput.value = precio;

    priceInput.addEventListener('input', updateProductsSummary);
    removeBtn.addEventListener('click', () => {
      rowEl.remove();
      if (productsListEl.children.length === 0) {
        collapseProductsSection();
        return;
      }
      updateProductsSummary();
    });

    productsListEl.appendChild(rowEl);
    updateProductsSummary();

    if (shouldFocus) {
      nameInput.focus();
    }
  }

  function openProductsSection() {
    if (isDestroyed) return;
    isProductsOpen = true;
    syncSectionVisibility();
    if (productsListEl.children.length === 0) {
      appendProductRow({ shouldFocus: true });
      return;
    }
    updateProductsSummary();
  }

  function openNoteSection() {
    if (isDestroyed) return;
    isNoteOpen = true;
    syncSectionVisibility();
    updateNoteCounter();
    noteInput.focus();
  }

  function closeNoteSection() {
    if (isDestroyed) return;
    isNoteOpen = false;
    noteInput.value = '';
    updateNoteCounter();
    syncSectionVisibility();
  }

  function validateAndCollect() {
    const note = isNoteOpen ? noteInput.value.trim() : '';

    if (!isProductsOpen) {
      return { ok: true, products: [], note, itemsTotalCents: 0 };
    }

    const products = [];
    let itemsTotalCents = 0;
    const rows = productsListEl.querySelectorAll('.product-row');

    for (const row of rows) {
      const nameInput = row.querySelector('.product-name-input');
      const priceInput = row.querySelector('.product-price-input');
      const trimmedName = nameInput.value.trim();
      const rawPriceText = priceInput.value.trim();
      const hasBadPriceInput = Boolean(priceInput.validity?.badInput);

      if (!trimmedName && !rawPriceText && !hasBadPriceInput) {
        continue;
      }

      if (!trimmedName) {
        return {
          ok: false,
          error: ERROR_MESSAGES.missingName,
          focusEl: nameInput,
        };
      }

      const priceCents = hasBadPriceInput ? 0 : parsePositiveCents(rawPriceText);
      if (priceCents <= 0) {
        return {
          ok: false,
          error: ERROR_MESSAGES.invalidPrice,
          focusEl: priceInput,
        };
      }

      products.push({
        nombre: trimmedName,
        precio: priceCents / CENTS_SCALE,
      });
      itemsTotalCents += priceCents;
    }

    return { ok: true, products, note, itemsTotalCents };
  }

  openProductsBtn.addEventListener('click', openProductsSection);
  openNoteBtn.addEventListener('click', openNoteSection);
  closeProductsBtn.addEventListener('click', collapseProductsSection);
  closeNoteBtn.addEventListener('click', closeNoteSection);
  addProductBtn.addEventListener('click', () => appendProductRow({ shouldFocus: true }));
  noteInput.addEventListener('input', updateNoteCounter);

  if (isProductsOpen) {
    seedProducts.forEach((item) => appendProductRow(item));
  }
  if (isNoteOpen) {
    noteInput.value = seedNote;
  }
  updateNoteCounter();
  syncSectionVisibility();
  updateProductsSummary();

  return {
    syncTicketTotal: updateProductsSummary,
    validateAndCollect,
    destroy() {
      isDestroyed = true;
      container.replaceChildren();
    },
  };
}

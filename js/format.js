const DEFAULT_CURRENCY = 'MXN';
const DEFAULT_LOCALE = 'es-MX';
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})/;
const MONTH_KEY_PATTERN = /^(\d{4})-(\d{2})$/;

const HTML_ESCAPE_MAP = Object.freeze({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
});

function toSafeNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseLocalIsoDate(isoDate) {
  if (typeof isoDate !== 'string') {
    return null;
  }
  const match = ISO_DATE_PATTERN.exec(isoDate.trim());
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);
  // Construir fecha local evita desfase de día por medianoche UTC.
  const date = new Date(year, monthIndex, day);

  if (
    date.getFullYear() !== year ||
    date.getMonth() !== monthIndex ||
    date.getDate() !== day
  ) {
    return null;
  }

  return date;
}

function parseLocalMonthDate(monthKey) {
  if (typeof monthKey !== 'string') {
    return null;
  }
  const match = MONTH_KEY_PATTERN.exec(monthKey.trim());
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const date = new Date(year, monthIndex, 1);

  if (date.getFullYear() !== year || date.getMonth() !== monthIndex) {
    return null;
  }

  return date;
}

function capitalizeFirst(text) {
  if (!text) {
    return '';
  }
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function escapeHtml(value) {
  if (value === null || value === undefined) {
    return '';
  }
  return String(value).replace(/[&<>"']/g, (char) => HTML_ESCAPE_MAP[char]);
}

export function formatCurrency(amount, currency = DEFAULT_CURRENCY, locale = DEFAULT_LOCALE) {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
  }).format(toSafeNumber(amount));
}

export function formatCurrencyCompact(amount, currency = DEFAULT_CURRENCY, locale = DEFAULT_LOCALE) {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(toSafeNumber(amount));
}

function formatRangeAmount(amount, currency = DEFAULT_CURRENCY, locale = DEFAULT_LOCALE) {
  const safeAmount = toSafeNumber(amount);
  // Evita decimales innecesarios en montos enteros, pero conserva centavos si existen.
  if (Number.isInteger(safeAmount)) {
    return formatCurrencyCompact(safeAmount, currency, locale);
  }
  return formatCurrency(safeAmount, currency, locale);
}

function parseDisplayBound(value) {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }

  return null;
}

export function formatPriceRangeLabel(range, currency = DEFAULT_CURRENCY, locale = DEFAULT_LOCALE) {
  if (!range) {
    return '';
  }

  const minValue = parseDisplayBound(range.min);
  const maxValue = parseDisplayBound(range.max);

  if (minValue === null && maxValue === null) {
    return '';
  }

  if (minValue === null) {
    return `Hasta ${formatRangeAmount(maxValue, currency, locale)}`;
  }

  if (maxValue === null) {
    return `Desde ${formatRangeAmount(minValue, currency, locale)}`;
  }

  if (minValue === maxValue) {
    return `${formatRangeAmount(minValue, currency, locale)} exactos`;
  }

  return `${formatRangeAmount(minValue, currency, locale)} a ${formatRangeAmount(maxValue, currency, locale)}`;
}

export function resolvePriceRangeLabel(range, currency = DEFAULT_CURRENCY, locale = DEFAULT_LOCALE) {
  if (!range) {
    return '';
  }

  const customLabel = typeof range.label === 'string' ? range.label.trim() : '';
  if (customLabel) {
    return customLabel;
  }

  return formatPriceRangeLabel(range, currency, locale);
}

export function getTodayIso() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getCurrentMonthKey() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function formatMonthHeading(monthKey) {
  const date = parseLocalMonthDate(monthKey);
  if (!date) {
    return String(monthKey || '');
  }

  const monthName = new Intl.DateTimeFormat(DEFAULT_LOCALE, { month: 'long' }).format(date);
  return `${capitalizeFirst(monthName)} ${date.getFullYear()}`;
}

export function formatShortDate(isoDate) {
  const date = parseLocalIsoDate(isoDate);
  if (!date) {
    return String(isoDate || '');
  }

  return new Intl.DateTimeFormat(DEFAULT_LOCALE, {
    day: 'numeric',
    month: 'short',
  }).format(date);
}

export function formatLongDate(isoDate) {
  const date = parseLocalIsoDate(isoDate);
  if (!date) {
    return String(isoDate || '');
  }

  return new Intl.DateTimeFormat(DEFAULT_LOCALE, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

export function formatSyncDateTime(isoTimestamp) {
  if (!isoTimestamp) {
    return '';
  }
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return String(isoTimestamp);
  }

  return new Intl.DateTimeFormat(DEFAULT_LOCALE, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function formatMonthShort(monthKey) {
  const date = parseLocalMonthDate(monthKey);
  if (!date) {
    return String(monthKey || '');
  }

  return new Intl.DateTimeFormat(DEFAULT_LOCALE, { month: 'short' }).format(date);
}

export function resolveStoreName(purchase, stores) {
  if (!purchase) {
    return '';
  }

  if (Array.isArray(stores) && purchase.tiendaId) {
    const matchedStore = stores.find((store) => store.id === purchase.tiendaId);
    if (matchedStore?.nombre) {
      return matchedStore.nombre;
    }
  }

  return purchase.tiendaNombre || '';
}

export function computeStoreStats(storeId, purchases) {
  if (!Array.isArray(purchases) || !storeId) {
    return { visits: 0, total: 0, average: 0 };
  }

  let visits = 0;
  let total = 0;

  for (const purchase of purchases) {
    if (purchase?.tiendaId !== storeId) {
      continue;
    }
    visits += 1;
    total += toSafeNumber(purchase.total);
  }

  const average = visits > 0 ? total / visits : 0;
  return { visits, total, average };
}

export function groupPurchasesByStore(purchases, stores) {
  if (!Array.isArray(purchases) || purchases.length === 0) {
    return [];
  }

  const groups = new Map();

  for (const purchase of purchases) {
    if (!purchase) {
      continue;
    }
    const storeId = purchase.tiendaId || '';
    const name = resolveStoreName(purchase, stores) || 'Sin tienda';
    const groupKey = storeId || `name:${name.toLowerCase()}`;
    const existing = groups.get(groupKey) || { storeId, name, visits: 0, total: 0, average: 0 };

    existing.visits += 1;
    existing.total += toSafeNumber(purchase.total);
    groups.set(groupKey, existing);
  }

  const result = Array.from(groups.values()).map((entry) => ({
    ...entry,
    average: entry.visits > 0 ? entry.total / entry.visits : 0,
  }));

  return result.sort((first, second) => second.total - first.total);
}

export function groupPurchasesByMonth(purchases) {
  if (!Array.isArray(purchases) || purchases.length === 0) {
    return [];
  }

  const totalsByMonth = new Map();

  for (const purchase of purchases) {
    const fecha = typeof purchase?.fecha === 'string' ? purchase.fecha.trim() : '';
    const monthKey = fecha.slice(0, 7);
    if (!MONTH_KEY_PATTERN.test(monthKey)) {
      continue;
    }

    const previousTotal = totalsByMonth.get(monthKey) || 0;
    totalsByMonth.set(monthKey, previousTotal + toSafeNumber(purchase.total));
  }

  return Array.from(totalsByMonth.entries())
    .sort(([firstKey], [secondKey]) => firstKey.localeCompare(secondKey))
    .map(([monthKey, total]) => ({
      monthKey,
      label: formatMonthShort(monthKey),
      total,
    }));
}

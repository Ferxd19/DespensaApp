import { SYNC_STATUS } from './config.js';

const DB_NAME = 'mi-despensa-db';
const DB_VERSION = 1;

const STORE_PURCHASES = 'purchases';
const STORE_STORES = 'stores';
const STORE_SETTINGS = 'settings';

const INDEX_PURCHASES_DATE = 'by_fecha';
const INDEX_PURCHASES_SYNC = 'by_estadoSync';

const BUDGET_SETTING_KEY = 'budget';
const CUSTOM_PRICE_RANGES_KEY = 'customPriceRanges';
const MAX_CUSTOM_RANGE_LABEL_LENGTH = 40;
const CENTS_SCALE = 100;
const STORE_LOCALE = 'es-MX';
const UUID_BYTE_LENGTH = 16;

let databasePromise = null;

function createSchema(db) {
  if (!db.objectStoreNames.contains(STORE_PURCHASES)) {
    const purchasesStore = db.createObjectStore(STORE_PURCHASES, { keyPath: 'id' });
    purchasesStore.createIndex(INDEX_PURCHASES_DATE, 'fecha', { unique: false });
    purchasesStore.createIndex(INDEX_PURCHASES_SYNC, 'estadoSync', { unique: false });
  }

  if (!db.objectStoreNames.contains(STORE_STORES)) {
    db.createObjectStore(STORE_STORES, { keyPath: 'id' });
  }

  if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
    db.createObjectStore(STORE_SETTINGS, { keyPath: 'key' });
  }
}

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Error en operación de IndexedDB.'));
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error('Error en transacción de IndexedDB.'));
    transaction.onabort = () => reject(transaction.error || new Error('Transacción de IndexedDB abortada.'));
  });
}

function comparePurchasesDesc(first, second) {
  const firstDate = first?.fecha || '';
  const secondDate = second?.fecha || '';
  if (firstDate !== secondDate) {
    return secondDate.localeCompare(firstDate);
  }
  const firstUpdated = first?.actualizadaEn || '';
  const secondUpdated = second?.actualizadaEn || '';
  return secondUpdated.localeCompare(firstUpdated);
}

function toCleanStoreRecord(store) {
  return {
    id: String(store.id),
    nombre: String(store.nombre || '').trim(),
    creadaEn: String(store.creadaEn || ''),
    actualizadaEn: String(store.actualizadaEn || ''),
  };
}

function parseOptionalRangeBound(value) {
  if (value === null || value === undefined) {
    return null;
  }

  let numeric;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }
    numeric = Number(trimmed);
  } else if (typeof value === 'number') {
    numeric = value;
  } else {
    return Number.NaN;
  }

  if (!Number.isFinite(numeric) || numeric < 0) {
    return Number.NaN;
  }

  const scaled = Math.round(numeric * CENTS_SCALE);
  if (!Number.isSafeInteger(scaled)) {
    return Number.NaN;
  }

  return scaled / CENTS_SCALE;
}

function normalizeCustomPriceRange(raw) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!id) {
    return null;
  }

  const min = parseOptionalRangeBound(raw.min);
  const max = parseOptionalRangeBound(raw.max);
  if (Number.isNaN(min) || Number.isNaN(max)) {
    return null;
  }

  if (min === null && max === null) {
    return null;
  }

  if (min !== null && max !== null && min > max) {
    return null;
  }

  if (max !== null && max <= 0) {
    return null;
  }

  const label = typeof raw.label === 'string'
    ? raw.label.trim().slice(0, MAX_CUSTOM_RANGE_LABEL_LENGTH)
    : '';

  return {
    id,
    label,
    min,
    max,
    isCustom: true,
    inclusiveMax: true,
  };
}

export function generateId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }

  const bytes = new Uint8Array(UUID_BYTE_LENGTH);
  globalThis.crypto.getRandomValues(bytes);
  // RFC 4122 v4: fijar bits de versión (0100) y variante (10xx).
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0'));
  return [
    hex.slice(0, 4).join(''),
    hex.slice(4, 6).join(''),
    hex.slice(6, 8).join(''),
    hex.slice(8, 10).join(''),
    hex.slice(10, 16).join(''),
  ].join('-');
}

export function openDatabase() {
  if (databasePromise) {
    return databasePromise;
  }

  databasePromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB no está disponible en este navegador.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      createSchema(request.result);
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        databasePromise = null;
      };
      db.onclose = () => {
        databasePromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      databasePromise = null;
      reject(request.error || new Error('No se pudo abrir la base de datos local.'));
    };

    request.onblocked = () => {
      databasePromise = null;
      reject(new Error('La base de datos local está bloqueada por otra pestaña abierta.'));
    };
  });

  return databasePromise;
}

export async function getAllPurchases() {
  const db = await openDatabase();
  const tx = db.transaction(STORE_PURCHASES, 'readonly');
  const records = await requestToPromise(tx.objectStore(STORE_PURCHASES).getAll());
  await transactionDone(tx);
  return records.sort(comparePurchasesDesc);
}

export async function savePurchase(purchase) {
  if (!purchase || !purchase.id) {
    throw new TypeError('La compra debe incluir un identificador válido.');
  }

  const db = await openDatabase();
  const tx = db.transaction(STORE_PURCHASES, 'readwrite');
  tx.objectStore(STORE_PURCHASES).put(purchase);
  await transactionDone(tx);
  return purchase;
}

export async function deletePurchase(id) {
  if (!id) {
    throw new TypeError('Se requiere el identificador de la compra a eliminar.');
  }

  const db = await openDatabase();
  const tx = db.transaction(STORE_PURCHASES, 'readwrite');
  tx.objectStore(STORE_PURCHASES).delete(id);
  await transactionDone(tx);
}

export async function getAllStores() {
  const db = await openDatabase();
  const tx = db.transaction(STORE_STORES, 'readonly');
  const records = await requestToPromise(tx.objectStore(STORE_STORES).getAll());
  await transactionDone(tx);
  return records.sort((first, second) =>
    (first.nombre || '').localeCompare(second.nombre || '', STORE_LOCALE)
  );
}

export async function saveStore(store) {
  if (!store || !store.id) {
    throw new TypeError('La tienda debe incluir un identificador válido.');
  }

  const cleanStore = toCleanStoreRecord(store);
  const db = await openDatabase();
  const tx = db.transaction(STORE_STORES, 'readwrite');
  tx.objectStore(STORE_STORES).put(cleanStore);
  await transactionDone(tx);
  return cleanStore;
}

export async function deleteStore(id) {
  if (!id) {
    throw new TypeError('Se requiere el identificador de la tienda a eliminar.');
  }

  // Solo elimina de `stores`; el historial en `purchases` conserva tiendaNombre.
  const db = await openDatabase();
  const tx = db.transaction(STORE_STORES, 'readwrite');
  tx.objectStore(STORE_STORES).delete(id);
  await transactionDone(tx);
}

export async function getBudget(fallbackAmount) {
  const db = await openDatabase();
  const tx = db.transaction(STORE_SETTINGS, 'readonly');
  const record = await requestToPromise(tx.objectStore(STORE_SETTINGS).get(BUDGET_SETTING_KEY));
  await transactionDone(tx);

  if (record && typeof record.amount === 'number' && Number.isFinite(record.amount) && record.amount > 0) {
    return record.amount;
  }

  return fallbackAmount;
}

export async function saveBudget(amount) {
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    throw new TypeError('El presupuesto debe ser un número mayor a cero.');
  }

  const record = {
    key: BUDGET_SETTING_KEY,
    amount: numericAmount,
    updatedAt: new Date().toISOString(),
  };

  const db = await openDatabase();
  const tx = db.transaction(STORE_SETTINGS, 'readwrite');
  tx.objectStore(STORE_SETTINGS).put(record);
  await transactionDone(tx);
}

export async function getCustomPriceRanges() {
  const db = await openDatabase();
  const tx = db.transaction(STORE_SETTINGS, 'readonly');
  const record = await requestToPromise(tx.objectStore(STORE_SETTINGS).get(CUSTOM_PRICE_RANGES_KEY));
  await transactionDone(tx);

  if (!record || !Array.isArray(record.ranges)) {
    return [];
  }

  const seenIds = new Set();
  const validRanges = [];

  for (const rawRange of record.ranges) {
    const normalized = normalizeCustomPriceRange(rawRange);
    if (!normalized || seenIds.has(normalized.id)) {
      continue;
    }
    seenIds.add(normalized.id);
    validRanges.push(normalized);
  }

  return validRanges;
}

export async function saveCustomPriceRanges(ranges) {
  if (!Array.isArray(ranges)) {
    throw new TypeError('La lista de filtros personalizados debe ser un arreglo.');
  }

  const seenIds = new Set();
  const cleanRanges = [];

  for (const rawRange of ranges) {
    const normalized = normalizeCustomPriceRange(rawRange);
    if (!normalized) {
      throw new TypeError('Uno de los filtros de precio personalizados tiene datos inválidos.');
    }
    if (seenIds.has(normalized.id)) {
      throw new TypeError('Los filtros de precio personalizados no pueden repetir identificador.');
    }
    seenIds.add(normalized.id);
    cleanRanges.push(normalized);
  }

  const record = {
    key: CUSTOM_PRICE_RANGES_KEY,
    ranges: cleanRanges,
    updatedAt: new Date().toISOString(),
  };

  const db = await openDatabase();
  const tx = db.transaction(STORE_SETTINGS, 'readwrite');
  tx.objectStore(STORE_SETTINGS).put(record);
  await transactionDone(tx);
  return cleanRanges;
}

export async function getPendingPurchases() {
  const db = await openDatabase();
  const tx = db.transaction(STORE_PURCHASES, 'readonly');
  const index = tx.objectStore(STORE_PURCHASES).index(INDEX_PURCHASES_SYNC);
  const pending = await requestToPromise(index.getAll(SYNC_STATUS.PENDING));
  await transactionDone(tx);
  return pending.sort(comparePurchasesDesc);
}

export async function markPurchasesSynced(ids, syncedAt) {
  if (!Array.isArray(ids) || ids.length === 0) {
    return;
  }

  const timestamp = syncedAt || new Date().toISOString();
  const db = await openDatabase();
  const tx = db.transaction(STORE_PURCHASES, 'readwrite');
  const store = tx.objectStore(STORE_PURCHASES);

  for (const id of ids) {
    const getRequest = store.get(id);
    getRequest.onsuccess = () => {
      const existing = getRequest.result;
      if (!existing) {
        return;
      }
      store.put({
        ...existing,
        estadoSync: SYNC_STATUS.SYNCED,
        fechaSync: timestamp,
        actualizadaEn: timestamp,
      });
    };
  }

  await transactionDone(tx);
}

const CONFIG_URL = './data/config.json';

export const DEFAULT_CONFIG = Object.freeze({
  defaultBudget: 3500,
  budgetPresets: [2500, 3500, 5000],
  warningThresholdPercent: 80,
  dangerThresholdPercent: 100,
  currency: 'MXN',
  locale: 'es-MX',
  priceRanges: [
    { id: '', label: 'Todos', min: 0, max: null },
    { id: 'low', label: 'Menos de $500', min: 0, max: 500 },
    { id: 'mid', label: '$500 a $1,000', min: 500, max: 1000 },
    { id: 'high', label: 'Más de $1,000', min: 1000, max: null },
  ],
});

export const SYNC_STATUS = Object.freeze({
  PENDING: 'pendiente',
  SYNCED: 'sincronizada',
});

function cloneDefaultConfig() {
  return {
    ...DEFAULT_CONFIG,
    budgetPresets: [...DEFAULT_CONFIG.budgetPresets],
    priceRanges: DEFAULT_CONFIG.priceRanges.map((range) => ({ ...range })),
  };
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function mergeConfig(rawConfig) {
  if (!isPlainObject(rawConfig)) {
    throw new Error('La configuración recibida no tiene formato de objeto válido.');
  }

  const base = cloneDefaultConfig();

  if (typeof rawConfig.defaultBudget === 'number' && rawConfig.defaultBudget > 0) {
    base.defaultBudget = rawConfig.defaultBudget;
  }

  if (Array.isArray(rawConfig.budgetPresets) && rawConfig.budgetPresets.length > 0) {
    const validPresets = rawConfig.budgetPresets.filter(
      (preset) => typeof preset === 'number' && preset > 0
    );
    if (validPresets.length > 0) {
      base.budgetPresets = validPresets;
    }
  }

  if (typeof rawConfig.warningThresholdPercent === 'number' && rawConfig.warningThresholdPercent > 0) {
    base.warningThresholdPercent = rawConfig.warningThresholdPercent;
  }

  if (typeof rawConfig.dangerThresholdPercent === 'number' && rawConfig.dangerThresholdPercent > 0) {
    base.dangerThresholdPercent = rawConfig.dangerThresholdPercent;
  }

  if (typeof rawConfig.currency === 'string' && rawConfig.currency.trim()) {
    base.currency = rawConfig.currency.trim();
  }

  if (typeof rawConfig.locale === 'string' && rawConfig.locale.trim()) {
    base.locale = rawConfig.locale.trim();
  }

  if (Array.isArray(rawConfig.priceRanges) && rawConfig.priceRanges.length > 0) {
    base.priceRanges = rawConfig.priceRanges.map((range) => ({ ...range }));
  }

  return base;
}

export async function loadAppConfig() {
  try {
    // El Service Worker aplica network-first con respaldo en caché para config.json.
    const response = await fetch(CONFIG_URL);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} al cargar ${CONFIG_URL}`);
    }
    const parsedConfig = await response.json();
    return mergeConfig(parsedConfig);
  } catch (error) {
    console.warn('No se pudo cargar data/config.json; usando configuración por defecto.', error);
    return cloneDefaultConfig();
  }
}

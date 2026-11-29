let monthlyChart = null;
let storeChart = null;

function readThemeTokens() {
  const styles = getComputedStyle(document.documentElement);
  const read = (name, fallback) => styles.getPropertyValue(name).trim() || fallback;

  return {
    accent: read('--color-accent', '#2F4A3A'),
    sage: read('--color-sage', '#8FA68E'),
    muted: read('--color-muted', '#7A857D'),
    line: read('--color-line', '#ECE5D6'),
    text: read('--color-text', '#24312A'),
    fontSans: read('--font-sans', 'system-ui, sans-serif'),
  };
}

function createCurrencyFormatters(locale, currency) {
  const axisFormatter = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  });

  const tooltipFormatter = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  return {
    formatAxis: (value) => axisFormatter.format(Number(value) || 0),
    formatTooltip: (value) => tooltipFormatter.format(Number(value) || 0),
  };
}

function buildTooltipPlugin(formatTooltip, valueAxis) {
  return {
    legend: { display: false },
    tooltip: {
      callbacks: {
        label(context) {
          return formatTooltip(context.parsed[valueAxis] ?? context.raw ?? 0);
        },
      },
    },
  };
}

function renderMonthlyChart({ canvas, monthlyData, currentMonthKey, tokens, formatters }) {
  const labels = monthlyData.map((item) => item.label);
  const values = monthlyData.map((item) => Number(item.total) || 0);
  const colors = monthlyData.map((item) =>
    item.monthKey === currentMonthKey ? tokens.accent : tokens.sage
  );

  monthlyChart = new window.Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          data: values,
          backgroundColor: colors,
          borderRadius: 10,
          borderSkipped: false,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: buildTooltipPlugin(formatters.formatTooltip, 'y'),
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: {
            color: tokens.muted,
            font: { family: tokens.fontSans, size: 12, weight: '600' },
          },
        },
        y: {
          beginAtZero: true,
          grid: { color: tokens.line },
          border: { display: false },
          ticks: {
            color: tokens.muted,
            font: { family: tokens.fontSans, size: 11 },
            callback: formatters.formatAxis,
          },
        },
      },
    },
  });
}

function findTopStoreIndex(values) {
  let topIndex = -1;
  let maxTotal = 0;

  for (let i = 0; i < values.length; i += 1) {
    if (values[i] > maxTotal) {
      maxTotal = values[i];
      topIndex = i;
    }
  }

  return topIndex;
}

function renderStoreChart({ canvas, storeData, tokens, formatters }) {
  const labels = storeData.map((item) => item.name);
  const values = storeData.map((item) => Number(item.total) || 0);
  const topStoreIndex = findTopStoreIndex(values);
  const colors = values.map((_, index) =>
    index === topStoreIndex ? tokens.accent : tokens.sage
  );

  storeChart = new window.Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          data: values,
          backgroundColor: colors,
          borderRadius: 8,
          borderSkipped: false,
        },
      ],
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: buildTooltipPlugin(formatters.formatTooltip, 'x'),
      scales: {
        x: {
          beginAtZero: true,
          grid: { color: tokens.line },
          border: { display: false },
          ticks: {
            color: tokens.muted,
            font: { family: tokens.fontSans, size: 11 },
            callback: formatters.formatAxis,
          },
        },
        y: {
          grid: { display: false },
          border: { display: false },
          ticks: {
            color: tokens.text,
            font: { family: tokens.fontSans, size: 12, weight: '600' },
          },
        },
      },
    },
  });
}

export function destroySummaryCharts() {
  if (monthlyChart) {
    monthlyChart.destroy();
    monthlyChart = null;
  }
  if (storeChart) {
    storeChart.destroy();
    storeChart = null;
  }
}

export function renderSummaryCharts({
  monthlyData = [],
  storeData = [],
  currentMonthKey = '',
  currency = 'MXN',
  locale = 'es-MX',
} = {}) {
  destroySummaryCharts();

  if (typeof window.Chart !== 'function') {
    console.warn('Chart.js no está disponible; no se pudieron dibujar las gráficas.');
    return;
  }

  const tokens = readThemeTokens();
  const formatters = createCurrencyFormatters(locale, currency);

  const monthlyCanvas = document.getElementById('chart-monthly');
  if (monthlyCanvas && monthlyData.length > 0) {
    renderMonthlyChart({
      canvas: monthlyCanvas,
      monthlyData,
      currentMonthKey,
      tokens,
      formatters,
    });
  }

  const storeCanvas = document.getElementById('chart-by-store');
  if (storeCanvas && storeData.length > 0) {
    renderStoreChart({
      canvas: storeCanvas,
      storeData,
      tokens,
      formatters,
    });
  }
}

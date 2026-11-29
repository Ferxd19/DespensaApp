import { getPendingPurchases, markPurchasesSynced } from './db.js';

const SYNC_DELAY_MS = 1200;

function waitForDelay(durationMs) {
  return new Promise((resolve) => {
    setTimeout(resolve, durationMs);
  });
}

// Punto único de integración con Supabase: reemplazar únicamente esta función al conectar el backend real.
export async function sendPendingPurchases(pendingPurchases) {
  if (!Array.isArray(pendingPurchases)) {
    throw new TypeError('Se esperaba una lista de compras pendientes para sincronizar.');
  }

  await waitForDelay(SYNC_DELAY_MS);

  return {
    syncedIds: pendingPurchases.map((purchase) => purchase.id),
    syncedAt: new Date().toISOString(),
  };
}

export async function syncPendingData() {
  if (!navigator.onLine) {
    return {
      ok: false,
      reason: 'offline',
      syncedCount: 0,
    };
  }

  const pendingPurchases = await getPendingPurchases();
  if (pendingPurchases.length === 0) {
    return {
      ok: true,
      reason: 'nothing-pending',
      syncedCount: 0,
    };
  }

  const { syncedIds, syncedAt } = await sendPendingPurchases(pendingPurchases);
  await markPurchasesSynced(syncedIds, syncedAt);

  return {
    ok: true,
    reason: 'synced',
    syncedCount: syncedIds.length,
    syncedAt,
  };
}

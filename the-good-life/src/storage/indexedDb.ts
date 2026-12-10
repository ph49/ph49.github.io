import type { Plan } from '../types/plan';
import { normalizePlan } from './exportUtils';
import type { GoogleSheetsConfig } from './googleSheets';

const DB_NAME = 'the_good_life_db';
const DB_VERSION = 2;
const STORE_NAME = 'plans';
const ACTIVE_PLAN_KEY = 'active_plan';
const WALKTHROUGH_KEY = 'walkthrough_seen';
const GOOGLE_SHEETS_KEY = 'google_sheets_config';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this environment.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB.'));
  });
}

export async function loadPlanFromDb(): Promise<Plan | null> {
  try {
    const db = await openDatabase();
    return await new Promise<Plan | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(ACTIVE_PLAN_KEY);
      req.onsuccess = () => {
        const raw = req.result;
        if (!raw) {
          resolve(null);
          return;
        }
        try {
          resolve(normalizePlan(raw));
        } catch {
          resolve(null);
        }
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to read plan from IndexedDB.'));
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

export async function savePlanToDb(plan: Plan): Promise<void> {
  const db = await openDatabase();
  const payload: Plan = {
    ...plan,
    updatedAt: new Date().toISOString(),
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(payload, ACTIVE_PLAN_KEY);
    req.onerror = () => reject(req.error ?? new Error('Failed to save plan to IndexedDB.'));
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('IndexedDB write transaction failed.'));
    };
  });
}

export async function loadWalkthroughSeen(): Promise<boolean> {
  try {
    const db = await openDatabase();
    return await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(WALKTHROUGH_KEY);
      req.onsuccess = () => resolve(Boolean(req.result));
      req.onerror = () => reject(req.error ?? new Error('Failed to read walkthrough flag.'));
      tx.oncomplete = () => db.close();
    });
  } catch {
    return false;
  }
}

export async function saveWalkthroughSeen(seen: boolean): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(seen, WALKTHROUGH_KEY);
      req.onerror = () => reject(req.error ?? new Error('Failed to save walkthrough flag.'));
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('IndexedDB write transaction failed.'));
      };
    });
  } catch {
    // Graceful no-op when storage unavailable
  }
}

export async function loadGoogleSheetsConfig(): Promise<GoogleSheetsConfig | null> {
  try {
    const db = await openDatabase();
    return await new Promise<GoogleSheetsConfig | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(GOOGLE_SHEETS_KEY);
      req.onsuccess = () => resolve((req.result as GoogleSheetsConfig | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('Failed to read Google Sheets config.'));
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

export async function saveGoogleSheetsConfig(
  config: GoogleSheetsConfig | null,
): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      if (config === null) {
        store.delete(GOOGLE_SHEETS_KEY);
      } else {
        store.put(config, GOOGLE_SHEETS_KEY);
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('IndexedDB write transaction failed.'));
      };
    });
  } catch {
    // Graceful no-op when storage unavailable
  }
}

/**
 * Clears the stored plan AND resets the walkthrough flag so Reset Default
 * triggers the interactive guided walkthrough (EXT-06).
 * Preserves local Google Sheets OAuth config so the user doesn't have to re-enter it.
 */
export async function clearPlanDb(): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.delete(ACTIVE_PLAN_KEY);
    store.delete(WALKTHROUGH_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('IndexedDB clear transaction failed.'));
    };
  });
}

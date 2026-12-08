import { STATE_VERSION } from '../sim/sim';
import type { SimState } from '../sim/types';

// Autosave to IndexedDB in the browser (or the desktop app's own storage), so
// a class can close the computer and pick the colony up again next lesson.

const DB = 'ant-colony-sim';
const STORE = 'saves';
const KEY = 'current';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveColony(s: SimState): Promise<void> {
  try {
    const db = await open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({ savedAt: Date.now(), state: s }, KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (e) {
    console.warn('Autosave failed', e);
  }
}

export async function loadColony(): Promise<{ savedAt: number; state: SimState } | null> {
  try {
    const db = await open();
    const v = await new Promise<{ savedAt: number; state: SimState } | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!v || v.state?.version !== STATE_VERSION) return null;
    return v;
  } catch {
    return null;
  }
}

export async function deleteSave(): Promise<void> {
  try {
    const db = await open();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    /* ignore */
  }
}

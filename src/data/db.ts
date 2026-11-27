/** IndexedDB 轻量封装(promise 化,无依赖) */
import type {
  ClientRecord, PhotoRecord, SampleRecord, PigmentRecord, RecipeRecord, OrderRecord,
} from './types';

const DB_NAME = 'silicone-skin-color';
const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        const mk = (name: string, opts: IDBObjectStoreParameters) => {
          if (!db.objectStoreNames.contains(name)) return db.createObjectStore(name, opts);
          return null;
        };
        mk('clients', { keyPath: 'id', autoIncrement: true });
        mk('photos', { keyPath: 'id', autoIncrement: true });
        mk('samples', { keyPath: 'id', autoIncrement: true });
        mk('pigments', { keyPath: 'id' });
        mk('recipes', { keyPath: 'id', autoIncrement: true });
        mk('orders', { keyPath: 'id', autoIncrement: true });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

type StoreName = 'clients' | 'photos' | 'samples' | 'pigments' | 'recipes' | 'orders';

async function tx<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const db = {
  async all<T>(store: StoreName): Promise<T[]> {
    const dbi = await open();
    return new Promise((resolve, reject) => {
      const req = dbi.transaction(store).objectStore(store).getAll();
      req.onsuccess = () => resolve(req.result as T[]);
      req.onerror = () => reject(req.error);
    });
  },
  get<T>(store: StoreName, id: number | string): Promise<T | undefined> {
    return tx<T | undefined>(store, 'readonly', (s) => s.get(id) as IDBRequest<T | undefined>);
  },
  put(store: StoreName, rec: object): Promise<number | string> {
    return tx(store, 'readwrite', (s) => s.put(rec)) as Promise<number | string>;
  },
  del(store: StoreName, id: number | string): Promise<undefined> {
    return tx(store, 'readwrite', (s) => s.delete(id));
  },
  async clear(store: StoreName): Promise<void> {
    await tx(store, 'readwrite', (s) => s.clear());
  },
};

export const stores = {
  clients: 'clients' as const,
  photos: 'photos' as const,
  samples: 'samples' as const,
  pigments: 'pigments' as const,
  recipes: 'recipes' as const,
  orders: 'orders' as const,
};

export type {
  ClientRecord, PhotoRecord, SampleRecord, PigmentRecord, RecipeRecord, OrderRecord,
};

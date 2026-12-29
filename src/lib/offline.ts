"use client";

/**
 * Copia local del himnario para usarlo SIN conexión.
 * Guarda todas las canciones y categorías en IndexedDB (más espacio que localStorage)
 * y las renueva cada vez que el dispositivo tiene internet.
 */
import type { Category, Song } from "./types";

const DB_NAME = "himnario-offline";
const STORE = "kv";
const DATA_KEY = "catalogo";
const MIN_SYNC_INTERVAL = 10 * 60 * 1000; // no volver a descargar antes de 10 minutos

export interface OfflineData {
  songs: Song[];
  categories: Category[];
  syncedAt: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error("IndexedDB no disponible")); return; }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(key: string): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Lee el himnario guardado en este dispositivo (null si todavía no se descargó). */
export async function loadOfflineData(): Promise<OfflineData | null> {
  try {
    return (await idbGet<OfflineData>(DATA_KEY)) ?? null;
  } catch {
    return null;
  }
}

/**
 * Descarga el himnario completo y lo guarda en el dispositivo.
 * Devuelve los datos guardados, o null si no hubo conexión.
 */
export async function syncOfflineData(force = false): Promise<OfflineData | null> {
  try {
    if (!force) {
      const current = await loadOfflineData();
      if (current && Date.now() - current.syncedAt < MIN_SYNC_INTERVAL) return current;
    }
    const res = await fetch("/api/offline-data", { cache: "no-store" });
    if (!res.ok) return null;
    const json = (await res.json()) as { songs: Song[]; categories: Category[] };
    if (!Array.isArray(json.songs) || json.songs.length === 0) return null;
    const data: OfflineData = { songs: json.songs, categories: json.categories ?? [], syncedAt: Date.now() };
    await idbSet(DATA_KEY, data);
    return data;
  } catch {
    return null; // sin conexión: se sigue usando la copia que ya existe
  }
}

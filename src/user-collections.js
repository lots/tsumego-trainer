// IndexedDB storage for collections imported in the browser.
// These live next to (never inside) the built-in dataset in window.TSUMEGO_DATA.
// Progress stays in localStorage (tsumego.v2) keyed by problem id, as before.
const DB_NAME = 'tsumego.collections'
const DB_VERSION = 1
const STORE = 'collections'

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB is not available')); return }
    let req
    try { req = indexedDB.open(DB_NAME, DB_VERSION) } catch (e) { reject(e); return }
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'setId' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'))
    req.onblocked = () => reject(new Error('IndexedDB open blocked'))
  })
}

function requestResult(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error || new Error('IndexedDB request failed'))
  })
}

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'))
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'))
  })
}

/** All user collections, sorted by import time then set id. Never throws for missing IDB. */
export async function loadImportedCollections() {
  let db
  try { db = await openDb() } catch (e) { return [] }
  try {
    const tx = db.transaction(STORE, 'readonly')
    const all = await requestResult(tx.objectStore(STORE).getAll())
    return (Array.isArray(all) ? all : []).slice().sort((a, b) => {
      const ta = Date.parse(a.importedAt) || 0; const tb = Date.parse(b.importedAt) || 0
      return ta - tb || String(a.setId).localeCompare(String(b.setId))
    })
  } catch (e) {
    return []
  } finally {
    db.close()
  }
}

/** Insert or replace a collection record (keyed by setId). */
export async function saveImportedCollection(collection) {
  const db = await openDb()
  try {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(collection)
    await transactionDone(tx)
  } finally {
    db.close()
  }
}

/** Remove one imported collection by its set id. */
export async function deleteImportedCollection(setId) {
  const db = await openDb()
  try {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).delete(setId)
    await transactionDone(tx)
  } finally {
    db.close()
  }
}

/** True when the browser lets us open the collections database. */
export async function canStoreImportedCollections() {
  try { const db = await openDb(); db.close(); return true } catch (e) { return false }
}

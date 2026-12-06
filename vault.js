/**
 * Private Folder - Triple Security System (Android & iOS PWA)
 * Mirrors Time.bat:
 *   UNLOCK_PASS      = "121212"
 *   DELETE_PASS      = "909090"
 *   TEMP_DELETE_PASS = "707070"
 */

export const PINS = Object.freeze({
  UNLOCK: '121212',
  DELETE: '909090',
  TEMP_DELETE: '707070',
});

const DB_NAME = 'PrivateFolderVaultDB';
const DB_VERSION = 1;
const STORE_ITEMS = 'items';
const STORE_TRASH = 'trash';

const LS_INIT = 'pf_vault_initialized';
const LS_LOCKED = 'pf_vault_locked';
const LS_SALT = 'pf_vault_salt';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

let dbPromise = null;
let sessionUnlockKey = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_ITEMS)) {
        db.createObjectStore(STORE_ITEMS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_TRASH)) {
        db.createObjectStore(STORE_TRASH, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function idbAll(storeName) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      })
  );
}

function idbPut(storeName, value) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(value);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      })
  );
}

function idbDelete(storeName, key) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      })
  );
}

function idbClear(storeName) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      })
  );
}

function idbReplaceAll(storeName, records) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        store.clear();
        for (const rec of records) {
          store.put(rec);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      })
  );
}

export function hasWebCrypto() {
  return Boolean(window.crypto && window.crypto.subtle);
}

function getOrCreateSalt() {
  let b64 = localStorage.getItem(LS_SALT);
  if (b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  const bytes = new Uint8Array(16);
  if (window.crypto && window.crypto.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  localStorage.setItem(LS_SALT, btoa(s));
  return bytes;
}

async function deriveKey(pin) {
  const salt = getOrCreateSalt();
  const baseKey = await window.crypto.subtle.importKey(
    'raw',
    encoder.encode(pin),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: 100000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptRecord(record, key) {
  if (record.encrypted) return record;

  const ivMeta = window.crypto.getRandomValues(new Uint8Array(12));
  const metaJson = JSON.stringify({
    kind: record.kind,
    name: record.name,
    mimeType: record.mimeType,
    size: record.size,
    text: record.text ?? null,
  });
  const encryptedMeta = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: ivMeta },
    key,
    encoder.encode(metaJson)
  );

  let ivData = null;
  let encryptedData = null;
  if (record.data instanceof ArrayBuffer) {
    ivData = window.crypto.getRandomValues(new Uint8Array(12));
    encryptedData = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: ivData },
      key,
      record.data
    );
  }

  return {
    id: record.id,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    encrypted: true,
    ivMeta: ivMeta.buffer,
    encryptedMeta,
    ivData: ivData ? ivData.buffer : null,
    encryptedData,
  };
}

async function decryptRecord(record, key) {
  if (!record.encrypted) return record;

  const metaPlainBuf = await window.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(record.ivMeta) },
    key,
    record.encryptedMeta
  );
  const meta = JSON.parse(decoder.decode(metaPlainBuf));

  let data = null;
  if (record.encryptedData && record.ivData) {
    data = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(record.ivData) },
      key,
      record.encryptedData
    );
  }

  return {
    id: record.id,
    kind: meta.kind,
    name: meta.name,
    mimeType: meta.mimeType,
    size: meta.size,
    text: meta.text,
    data,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    encrypted: false,
  };
}

function makeId() {
  if (window.crypto && window.crypto.randomUUID) {
    return window.crypto.randomUUID();
  }
  return 'id_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
}

export async function initVault() {
  await openDB();
  const initialized = localStorage.getItem(LS_INIT) === 'true';
  let justCreated = false;
  if (!initialized) {
    localStorage.setItem(LS_INIT, 'true');
    localStorage.setItem(LS_LOCKED, 'false');
    justCreated = true;
  }
  return {
    justCreated,
    locked: isLocked(),
    cryptoAvailable: hasWebCrypto(),
  };
}

export function isLocked() {
  return localStorage.getItem(LS_LOCKED) === 'true';
}

export async function listItems() {
  const rows = await idbAll(STORE_ITEMS);
  return rows
    .filter((r) => !r.encrypted)
    .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
}

export async function getVaultCounts() {
  const [items, trash] = await Promise.all([idbAll(STORE_ITEMS), idbAll(STORE_TRASH)]);
  return {
    itemCount: items.length,
    trashCount: trash.length,
  };
}

export async function addFiles(fileList) {
  const now = Date.now();
  for (const file of fileList) {
    const buffer = await file.arrayBuffer();
    await idbPut(STORE_ITEMS, {
      id: makeId(),
      kind: 'file',
      name: file.name || 'Untitled file',
      mimeType: file.type || 'application/octet-stream',
      size: file.size ?? buffer.byteLength,
      text: null,
      data: buffer,
      createdAt: now,
      updatedAt: now,
      encrypted: false,
    });
  }
}

export async function saveNote({ id, name, text }) {
  const now = Date.now();
  const cleanName = (name || '').trim() || 'Untitled Note';
  const cleanText = text || '';
  if (id) {
    const existing = (await idbAll(STORE_ITEMS)).find((r) => r.id === id);
    await idbPut(STORE_ITEMS, {
      id,
      kind: 'note',
      name: cleanName,
      mimeType: 'text/plain',
      size: encoder.encode(cleanText).byteLength,
      text: cleanText,
      data: null,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
      encrypted: false,
    });
  } else {
    await idbPut(STORE_ITEMS, {
      id: makeId(),
      kind: 'note',
      name: cleanName,
      mimeType: 'text/plain',
      size: encoder.encode(cleanText).byteLength,
      text: cleanText,
      data: null,
      createdAt: now,
      updatedAt: now,
      encrypted: false,
    });
  }
}

export async function deleteItem(id) {
  await idbDelete(STORE_ITEMS, id);
}

export async function lockFolder() {
  const rows = await idbAll(STORE_ITEMS);
  if (hasWebCrypto() && rows.length > 0) {
    const key = await deriveKey(PINS.UNLOCK);
    const sealed = [];
    for (const row of rows) {
      sealed.push(await encryptRecord(row, key));
    }
    await idbReplaceAll(STORE_ITEMS, sealed);
  }
  sessionUnlockKey = null;
  localStorage.setItem(LS_LOCKED, 'true');
}

export async function verifySecurityPin(pin) {
  const trimmed = (pin || '').trim();

  if (trimmed === PINS.UNLOCK) {
    const rows = await idbAll(STORE_ITEMS);
    if (rows.some((r) => r.encrypted)) {
      if (!hasWebCrypto()) {
        throw new Error('Encrypted items require HTTPS or localhost to unlock.');
      }
      const key = await deriveKey(PINS.UNLOCK);
      sessionUnlockKey = key;
      const opened = [];
      for (const row of rows) {
        opened.push(await decryptRecord(row, key));
      }
      await idbReplaceAll(STORE_ITEMS, opened);
    }
    localStorage.setItem(LS_LOCKED, 'false');
    return { action: 'unlock', message: 'Folder unlocked successfully!' };
  }

  if (trimmed === PINS.DELETE) {
    await idbClear(STORE_ITEMS);
    sessionUnlockKey = null;
    localStorage.setItem(LS_LOCKED, 'false');
    return {
      action: 'delete',
      message: 'Folder contents permanently deleted. Fresh Private folder ready.',
    };
  }

  if (trimmed === PINS.TEMP_DELETE) {
    const rows = await idbAll(STORE_ITEMS);
    const now = Date.now();
    await idbPut(STORE_TRASH, {
      id: makeId(),
      deletedAt: now,
      folderLabel: 'Private',
      itemCount: rows.length,
      encrypted: rows.some((r) => r.encrypted),
      items: rows,
    });
    await idbClear(STORE_ITEMS);
    sessionUnlockKey = null;
    localStorage.setItem(LS_LOCKED, 'false');
    return {
      action: 'temp_delete',
      movedCount: rows.length,
      message: 'SUCCESS! Folder moved to Recycle Bin. You can check it in Recycle Bin.',
    };
  }

  return { action: 'fail', message: 'Incorrect password!' };
}

export async function listTrashBatches() {
  const batches = await idbAll(STORE_TRASH);
  return batches.sort((a, b) => b.deletedAt - a.deletedAt);
}

export async function restoreTrashBatch(batchId) {
  const batches = await idbAll(STORE_TRASH);
  const batch = batches.find((b) => b.id === batchId);
  if (!batch) return 0;

  let key = sessionUnlockKey;
  if (batch.encrypted && !key) {
    if (!hasWebCrypto()) {
      throw new Error('Encrypted Recycle Bin items require HTTPS or localhost.');
    }
    key = await deriveKey(PINS.UNLOCK);
    sessionUnlockKey = key;
  }

  let restored = 0;
  for (const rawItem of batch.items || []) {
    const item = rawItem.encrypted ? await decryptRecord(rawItem, key) : rawItem;
    await idbPut(STORE_ITEMS, { ...item, id: makeId(), encrypted: false });
    restored += 1;
  }

  await idbDelete(STORE_TRASH, batchId);
  return restored;
}

export async function deleteTrashBatch(batchId) {
  await idbDelete(STORE_TRASH, batchId);
}

export async function emptyRecycleBin() {
  await idbClear(STORE_TRASH);
}

const storeName = "snapshots";
const databaseName = "second-brain-atlas.archive.v1";
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function openCache() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transaction(mode, operation) {
  const db = await openCache();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const result = operation(tx.objectStore(storeName));
      tx.oncomplete = () => resolve(result.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function readArchiveCache(ownerId) {
  try {
    return await transaction("readonly", store => store.get(ownerId));
  } catch {
    return null;
  }
}

async function cipher(hex, usage) {
  const bytes = Uint8Array.from(hex.match(/../g), byte => parseInt(byte, 16));
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, [usage]);
}

function encryptionParams(ownerId, cursor, nonce) {
  return { name: "AES-GCM", iv: nonce, additionalData: encoder.encode(databaseName + "/" + ownerId + "/" + cursor) };
}

export async function decryptArchiveCache(ownerId, key, envelope) {
  if (!envelope || !/^(0|[1-9]\d{0,18})$/.test(envelope.cursor)) return null;
  try {
    const secret = await cipher(key, "decrypt");
    const buffer = await crypto.subtle.decrypt(encryptionParams(ownerId, envelope.cursor, envelope.nonce),
      secret, envelope.contents);
    const snapshot = JSON.parse(decoder.decode(buffer));
    if (!Array.isArray(snapshot.records) || !Array.isArray(snapshot.evidence) || !Array.isArray(snapshot.applications)) return null;
    return { ...snapshot, cursor: envelope.cursor };
  } catch {
    return null;
  }
}

export async function saveArchiveCache(ownerId, key, snapshot) {
  try {
    const {cursor, records, evidence, applications} = snapshot;
    const secret = await cipher(key, "encrypt");
    const nonce = crypto.getRandomValues(new Uint8Array(12));
    const contents = await crypto.subtle.encrypt(encryptionParams(ownerId, cursor, nonce), secret,
      encoder.encode(JSON.stringify({records, evidence, applications})));
    await transaction("readwrite", store => {
      const existing = store.get(ownerId);
      existing.onsuccess = () => {
        const old = existing.result;
        // A slower tab may finish encrypting after a newer snapshot has been saved.
        if (!old || !/^(0|[1-9]\d{0,18})$/.test(old.cursor) || BigInt(old.cursor) <= BigInt(cursor)) {
          store.put({cursor, nonce, contents}, ownerId);
        }
      };
      return existing;
    });
  } catch {
    // Private browsing, quota limits or cleared storage can leave caching unavailable.
  }
}

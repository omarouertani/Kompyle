import { getDesktop } from "@/lib/desktop";

/**
 * Lasting, encrypted storage of the AI provider keys.
 * - Desktop app: the operating system's vault (desktop/key-vault.cjs).
 * - Browser: AES-GCM in IndexedDB, with a key that scripts cannot export.
 * Neither ever holds a key in plain text.
 */
export interface KeyVault {
  place: "system" | "browser";
  /** Keys in the order they were first added: the first one is Auto's default provider. */
  load(): Promise<Record<string, string>>;
  /** An empty value deletes the key. */
  save(id: string, value: string): Promise<void>;
}

interface StoredKey { iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer; addedAt: number }

const done = <T,>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

const committed = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onabort = () => reject(tx.error);
  tx.onerror = () => reject(tx.error);
});

async function openBrowserVault(): Promise<KeyVault> {
  const request = indexedDB.open("kompyle-keys", 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore("keys");
    request.result.createObjectStore("master");
  };
  const db = await done(request);
  db.onversionchange = () => db.close();

  const created = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  // Another tab may have created the master key first: the stored one wins.
  const setup = db.transaction("master", "readwrite");
  const saved = committed(setup);
  const existing = await done<CryptoKey | undefined>(setup.objectStore("master").get("key"));
  if (!existing) setup.objectStore("master").put(created, "key");
  await saved;
  const master = existing ?? created;

  // The provider is authenticated: a stored key cannot be moved to another one.
  const algorithm = (id: string, iv: Uint8Array<ArrayBuffer>) =>
    ({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(id) });

  return {
    place: "browser",
    async load() {
      const store = db.transaction("keys").objectStore("keys");
      const [ids, values] = await Promise.all([done(store.getAllKeys()), done<StoredKey[]>(store.getAll())]);
      const stored = ids.map((id, i) => ({ id: String(id), ...values[i] })).sort((a, b) => a.addedAt - b.addedAt);
      const keys: Record<string, string> = {};
      for (const { id, iv, data } of stored) {
        try {
          keys[id] = new TextDecoder().decode(await crypto.subtle.decrypt(algorithm(id, iv), master, data));
        } catch {
          // Unreadable entry: the user enters this key again.
        }
      }
      return keys;
    },
    async save(id, value) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = value ? await crypto.subtle.encrypt(algorithm(id, iv), master, new TextEncoder().encode(value)) : null;
      const tx = db.transaction("keys", "readwrite");
      const saved = committed(tx);
      const store = tx.objectStore("keys");
      if (data) {
        const previous = await done<StoredKey | undefined>(store.get(id));
        store.put({ iv, data, addedAt: previous?.addedAt ?? Date.now() } satisfies StoredKey, id);
      } else {
        store.delete(id);
      }
      await saved;
    },
  };
}

/** Null when nothing can be encrypted here (plain HTTP, blocked storage, no system vault). */
export async function openKeyVault(): Promise<KeyVault | null> {
  const desktop = getDesktop()?.keys;
  if (desktop) {
    if (!(await desktop.load())) return null;
    return {
      place: "system",
      load: async () => (await desktop.load()) ?? {},
      save: async (id, value) => {
        if (!(await desktop.save(id, value))) throw new Error("Key vault unavailable");
      },
    };
  }
  if (!globalThis.crypto?.subtle || typeof indexedDB === "undefined") return null;
  return openBrowserVault();
}

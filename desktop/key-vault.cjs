// AI provider keys of the desktop app, encrypted by the operating system
// (Windows DPAPI, macOS Keychain, libsecret or KWallet on Linux). The file holds
// ciphertext only. Without a real system vault nothing is written.

const fs = require("fs");
const path = require("path");

const ID = /^[a-z]{1,32}$/;
const MAX_LENGTH = 4096;

function createKeyVault({ file, safeStorage, platform = process.platform }) {
  // Calls run one after the other: two quick edits must not overwrite each other.
  let queue = Promise.resolve();
  const next = (task) => {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  };

  async function available() {
    // Chromium's "basic_text" backend uses a password that is public.
    if (platform === "linux" && ["basic_text", "unknown"].includes(safeStorage.getSelectedStorageBackend())) return false;
    return safeStorage.isAsyncEncryptionAvailable();
  }

  function read() {
    let text;
    try {
      text = fs.readFileSync(file, "utf-8");
    } catch (error) {
      if (error.code === "ENOENT") return {};
      throw error; // An unreadable file must not be replaced by an empty one.
    }
    try {
      const keys = JSON.parse(text).keys;
      return Object.fromEntries(Object.entries(keys ?? {}).filter(([id, data]) => ID.test(id) && typeof data === "string"));
    } catch {
      return {};
    }
  }

  function write(keys) {
    const temporary = `${file}.tmp`;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(temporary, JSON.stringify({ version: 1, keys }), { mode: 0o600 });
    fs.renameSync(temporary, file);
  }

  return {
    /** The readable keys in the order they were added, or null without a system vault. */
    load: () => next(async () => {
      if (!(await available())) return null;
      const keys = {};
      for (const [id, data] of Object.entries(read())) {
        try {
          keys[id] = (await safeStorage.decryptStringAsync(Buffer.from(data, "base64"))).result;
        } catch {
          // Encrypted by another account or computer: the user enters this key again.
        }
      }
      return keys;
    }),
    /** Saves a key; an empty value deletes it. Resolves true once it is on disk. */
    save: (id, value) => next(async () => {
      if (typeof id !== "string" || !ID.test(id) || typeof value !== "string" || value.length > MAX_LENGTH) return false;
      const keys = read();
      if (value) {
        if (!(await available())) return false;
        keys[id] = (await safeStorage.encryptStringAsync(value)).toString("base64");
      } else {
        delete keys[id];
      }
      write(keys);
      return true;
    }),
  };
}

module.exports = { createKeyVault };

const magic = new TextEncoder().encode("KOMPYLE-ENCRYPTED-1\n");
const saltSize = 16;
const nonceSize = 12;

export function isEncrypted(bytes: Uint8Array) {
  return magic.every((byte, i) => bytes[i] === byte);
}

async function passwordKey(password: string, salt: Uint8Array<ArrayBuffer>) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", iterations: 600000, salt }, key,
    { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function encryptBackup(data: ArrayBuffer, password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(saltSize));
  const iv = crypto.getRandomValues(new Uint8Array(nonceSize));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await passwordKey(password, salt), data);
  return new Blob([magic, salt, iv, encrypted], { type: "application/octet-stream" });
}

export async function decryptBackup(data: Uint8Array<ArrayBuffer>, password: string) {
  const start = magic.length;
  const salt = data.slice(start, start + saltSize);
  const iv = data.slice(start + saltSize, start + saltSize + nonceSize);
  return crypto.subtle.decrypt({ name: "AES-GCM", iv }, await passwordKey(password, salt),
    data.subarray(start + saltSize + nonceSize));
}

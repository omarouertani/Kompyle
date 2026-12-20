/** Non-secret selector for a private instance with a server-managed account. */
export const MANAGED_CLOUDFLARE = "cloudflare:managed";

export function cloudflareCredentials(value: string | undefined) {
  const match = /^([a-f0-9]{32}):([A-Za-z0-9_.-]{1,512})$/i.exec(value ?? "");
  return match ? { account: match[1], token: match[2] } : undefined;
}

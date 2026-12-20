import { cloudflareCredentials } from "./cloudflare";

// Only this server-side module reads the optional instance credentials.
export function managedCloudflare() {
  const account = process.env.KOMPYLE_CF_ACCOUNT_ID?.trim();
  const token = process.env.KOMPYLE_CF_API_TOKEN?.trim();
  return account && token ? cloudflareCredentials(account + ":" + token) : undefined;
}

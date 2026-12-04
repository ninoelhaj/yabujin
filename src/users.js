const WARM_TIMEOUT_MS = 2_500;

export async function warmUsers(client, ids) {
  const missing = [...new Set(ids)].filter((id) => id && !client.users.cache.has(id));
  if (missing.length === 0) {
    return;
  }
  const fetches = Promise.all(missing.map((id) => client.users.fetch(id).catch(() => null)));
  await Promise.race([fetches, new Promise((resolve) => setTimeout(resolve, WARM_TIMEOUT_MS))]);
}

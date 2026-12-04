/**
 * Database and Redis URLs, with the password optionally kept in its own
 * variable.
 *
 * Some hosting panels make it awkward to splice a password into the middle of
 * a URL, and a password containing characters such as @, # or / breaks the URL
 * unless it is percent-encoded. When DATABASE_PASSWORD or REDIS_PASSWORD is
 * set, it is encoded and placed into the matching URL; otherwise the URL is
 * used exactly as given, so existing deployments are unaffected.
 *
 * This file has no imports so prisma.config.ts can load it too.
 */
export function withPassword(
  url: string | undefined,
  password: string | undefined,
): string | undefined {
  if (!url || !password) return url;
  const parsed = new URL(url);
  // encodeURIComponent also escapes "%", which the URL setter would leave as is.
  parsed.password = encodeURIComponent(password);
  return parsed.toString();
}

export function databaseUrl(): string | undefined {
  return withPassword(process.env.DATABASE_URL, process.env.DATABASE_PASSWORD);
}

export function redisUrl(): string | undefined {
  return withPassword(process.env.REDIS_URL, process.env.REDIS_PASSWORD);
}

/**
 * Database and Redis URLs, with the password optionally kept in its own
 * variable.
 *
 * Some hosting panels make it awkward to splice a password into the middle of
 * a URL, and a password containing characters such as @, # or / breaks the URL
 * unless it is percent-encoded. When DATABASE_PASSWORD, REDIS_PASSWORD or
 * EMAIL_PASSWORD (for EMAIL_SERVER) is set, it is encoded and placed into the
 * matching URL; otherwise the URL is
 * used exactly as given, so existing deployments are unaffected.
 *
 * This file has no imports so prisma.config.ts can load it too.
 */
export function withPassword(
  url: string | undefined,
  password: string | undefined,
): string | undefined {
  const cleaned = password === undefined ? "" : cleanPassword(password);
  if (!url || !cleaned) return url;
  const parsed = new URL(url);
  // encodeURIComponent also escapes "%", which the URL setter would leave as is.
  parsed.password = encodeURIComponent(cleaned);
  return parsed.toString();
}

/**
 * Forgives the usual paste mistakes in a password field: spaces or a line
 * break around it, surrounding quotes, or a whole connection string pasted
 * where only its password belongs.
 */
export function cleanPassword(raw: string): string {
  let value = raw.trim();
  const quoted = value.match(/^(["'])([\s\S]*)\1$/);
  if (quoted) value = quoted[2];
  if (value.includes("://")) {
    try {
      const fromUrl = decodeURIComponent(new URL(value).password);
      if (fromUrl) return fromUrl;
    } catch {
      // Not a URL after all: use the value as it is.
    }
  }
  return value;
}

export function databaseUrl(): string | undefined {
  return withPassword(process.env.DATABASE_URL, process.env.DATABASE_PASSWORD);
}

export function redisUrl(): string | undefined {
  return withPassword(process.env.REDIS_URL, process.env.REDIS_PASSWORD);
}

export function smtpUrl(): string | undefined {
  return withPassword(process.env.EMAIL_SERVER, process.env.EMAIL_PASSWORD);
}

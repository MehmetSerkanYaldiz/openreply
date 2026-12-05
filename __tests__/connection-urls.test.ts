import { afterEach, describe, expect, it } from "vitest";
import { databaseUrl, redisUrl, withPassword } from "@/lib/connection-urls";

const saved = { ...process.env };

afterEach(() => {
  process.env = { ...saved };
});

describe("withPassword", () => {
  it("returns the URL unchanged when no password is given", () => {
    const url = "postgresql://user:secret@db.example.com:5432/app";
    expect(withPassword(url, undefined)).toBe(url);
    expect(withPassword(url, "")).toBe(url);
    expect(withPassword(undefined, "pw")).toBeUndefined();
  });

  it("puts the password into a Postgres URL", () => {
    expect(
      withPassword("postgresql://postgres.abc@pooler.example.com:5432/postgres", "Abc123"),
    ).toBe("postgresql://postgres.abc:Abc123@pooler.example.com:5432/postgres");
  });

  it("percent-encodes characters that would break the URL", () => {
    const url = withPassword("postgresql://u@h:5432/db", "p@ss:w/rd#%?")!;
    expect(url).toBe("postgresql://u:p%40ss%3Aw%2Frd%23%25%3F@h:5432/db");
    expect(decodeURIComponent(new URL(url).password)).toBe("p@ss:w/rd#%?");
  });

  it("replaces a placeholder password already in the URL", () => {
    expect(withPassword("redis://default:old@redis.example.com:13506", "new1")).toBe(
      "redis://default:new1@redis.example.com:13506",
    );
  });
});

describe("databaseUrl / redisUrl", () => {
  it("combine the URL and password variables", () => {
    process.env.DATABASE_URL = "postgresql://postgres.abc@pooler.example.com:5432/postgres";
    process.env.DATABASE_PASSWORD = "dbpw";
    process.env.REDIS_URL = "redis://default@redis.example.com:13506";
    process.env.REDIS_PASSWORD = "redispw";
    expect(databaseUrl()).toBe("postgresql://postgres.abc:dbpw@pooler.example.com:5432/postgres");
    expect(redisUrl()).toBe("redis://default:redispw@redis.example.com:13506");
  });

  it("leave a full URL alone when no separate password is set", () => {
    process.env.REDIS_URL = "redis://default:inline@redis.example.com:13506";
    delete process.env.REDIS_PASSWORD;
    expect(redisUrl()).toBe("redis://default:inline@redis.example.com:13506");
  });
});

describe("cleanPassword", () => {
  it("trims spaces and line breaks", async () => {
    const { cleanPassword } = await import("@/lib/connection-urls");
    expect(cleanPassword("  Abc123\n")).toBe("Abc123");
  });

  it("drops surrounding quotes", async () => {
    const { cleanPassword } = await import("@/lib/connection-urls");
    expect(cleanPassword('"Abc123"')).toBe("Abc123");
    expect(cleanPassword("'Abc123'")).toBe("Abc123");
  });

  it("takes the password out of a pasted connection string", async () => {
    const { cleanPassword } = await import("@/lib/connection-urls");
    expect(
      cleanPassword("postgresql://postgres.abc:S3cr%40t@pooler.example.com:5432/postgres"),
    ).toBe("S3cr@t");
  });

  it("is used by withPassword", () => {
    expect(withPassword("redis://default@h:1", " pw \n")).toBe("redis://default:pw@h:1");
    expect(withPassword("redis://default@h:1", "   ")).toBe("redis://default@h:1");
  });
});

describe("smtpUrl", () => {
  it("puts EMAIL_PASSWORD into EMAIL_SERVER and keeps the encoded user", async () => {
    const { smtpUrl } = await import("@/lib/connection-urls");
    process.env.EMAIL_SERVER = "smtps://no-reply%40example.de@smtp.hostinger.com:465";
    process.env.EMAIL_PASSWORD = "Mail1234x";
    expect(smtpUrl()).toBe("smtps://no-reply%40example.de:Mail1234x@smtp.hostinger.com:465");
  });
});

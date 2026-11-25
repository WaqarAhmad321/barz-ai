import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { parseConfig } from "./config.js";

const VALID_ENV = {
  NODE_ENV: "development",
  PORT: "4000",
  MONGODB_URI: "mongodb://localhost:27017/?directConnection=true",
  MONGODB_DB: "barz",
  CORS_ORIGINS: "http://localhost:5173, https://app.barz.example",
};

describe("parseConfig", () => {
  it("parses a complete environment and applies operational defaults", () => {
    expect(parseConfig(VALID_ENV)).toEqual({
      env: "development",
      port: 4000,
      logLevel: "info",
      mongodb: { uri: "mongodb://localhost:27017/?directConnection=true", dbName: "barz" },
      http: {
        allowedOrigins: ["http://localhost:5173", "https://app.barz.example"],
        trustProxyHops: 0,
      },
    });
  });

  it.each(["MONGODB_URI", "MONGODB_DB", "CORS_ORIGINS", "NODE_ENV", "PORT"])(
    "rejects a missing %s",
    (name) => {
      const env: Record<string, string | undefined> = { ...VALID_ENV, [name]: undefined };
      expect(() => parseConfig(env)).toThrow(ZodError);
    },
  );

  it.each(["*", "http://localhost:5173/", "localhost:5173", "ftp://files.example", " , "])(
    "rejects CORS_ORIGINS=%j",
    (value) => {
      expect(() => parseConfig({ ...VALID_ENV, CORS_ORIGINS: value })).toThrow(ZodError);
    },
  );

  it("rejects a connection string that is not MongoDB", () => {
    expect(() => parseConfig({ ...VALID_ENV, MONGODB_URI: "postgres://localhost/barz" })).toThrow(
      ZodError,
    );
  });
});

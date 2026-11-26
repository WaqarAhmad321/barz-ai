import { readFile } from "node:fs/promises";
import { Schema } from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildTestApp, type TestApp } from "../support/app.js";
import { indexesMissingFromDatabase } from "../support/indexes.js";

const COMPOSE_FILE = new URL("../../../docker-compose.yml", import.meta.url);

let first: TestApp;
let second: TestApp;

beforeAll(async () => {
  [first, second] = await Promise.all([buildTestApp(), buildTestApp()]);
});

afterAll(async () => {
  await Promise.all([first.close(), second.close()]);
});

describe("J-CORE-14 harness self-check", () => {
  it("runs on a replica set with the MongoDB major version compose pins", async () => {
    const admin = first.db.db?.admin();
    const hello = await admin?.command({ hello: 1 });
    expect(hello?.setName).toEqual(expect.any(String));
    const build = await admin?.buildInfo();
    const pinned = /image:\s*mongo:(\d+)\./.exec(await readFile(COMPOSE_FILE, "utf8"))?.[1];
    expect(pinned).toBeDefined();
    expect(String(build?.version).split(".")[0]).toBe(pinned);
  });

  it("commits a two-write transaction and rolls back a failing one", async () => {
    const items = first.db.collection("harness_items");
    await first.db.createCollection("harness_items");
    await first.db.transaction(async (session) => {
      await items.insertOne({ name: "a" }, { session });
      await items.insertOne({ name: "b" }, { session });
    });
    await expect(
      first.db.transaction(async (session) => {
        await items.insertOne({ name: "c" }, { session });
        throw new Error("second write failed");
      }),
    ).rejects.toThrow("second write failed");
    expect(await items.countDocuments()).toBe(2);
  });

  it("keeps autoIndex and autoCreate off", () => {
    expect(first.db.get("autoIndex")).toBe(false);
    expect(first.db.get("autoCreate")).toBe(false);
  });

  it("has every index the registered models declare, built by migrations", async () => {
    expect(await indexesMissingFromDatabase(first.db)).toEqual([]);
  });

  it("reports an index a model declares but no migration builds", async () => {
    const schema = new Schema({ email: String }, { collection: "probes" });
    schema.index({ email: 1 }, { unique: true });
    second.db.model("Probe", schema);
    expect(await indexesMissingFromDatabase(second.db)).toEqual(['probes {"email":1}']);
    await second.db.createCollection("probes");
    await second.db.collection("probes").createIndex({ email: 1 }, { unique: true }, {});
    expect(await indexesMissingFromDatabase(second.db)).toEqual([]);
    second.db.deleteModel("Probe");
  });
});

describe("two apps in one file", () => {
  it("give each app its own database", async () => {
    expect(first.db.name).not.toBe(second.db.name);
    await first.db.collection("isolation").insertOne({ owner: "first" });
    expect(await second.db.collection("isolation").countDocuments()).toBe(0);
  });

  it("keep the second app working after the first closes", async () => {
    const closing = await buildTestApp();
    await closing.close();
    await request(second.app).get("/api/v1/health/ready").expect(200);
    expect(await first.db.collection("isolation").countDocuments()).toBe(1);
  });
});

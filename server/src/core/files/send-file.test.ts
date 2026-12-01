import { Readable, Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { sendBody } from "./send-file.js";

function sink(chunks: string[]) {
  return new Writable({
    write(chunk: Buffer, _encoding, done) {
      chunks.push(chunk.toString());
      done();
    },
  });
}

describe("sending a file body", () => {
  it("streams the whole file", async () => {
    const chunks: string[] = [];
    await sendBody(Readable.from(["ab", "c"]), sink(chunks));
    expect(chunks.join("")).toBe("abc");
  });

  it("ignores a client that hung up before the transfer started", async () => {
    const closed = sink([]);
    closed.destroy();
    await expect(sendBody(Readable.from(["abc"]), closed)).resolves.toBeUndefined();
  });

  it("still fails on a file that can't be read", async () => {
    const broken = new Readable({
      read() {
        this.destroy(new Error("disk read failed"));
      },
    });
    await expect(sendBody(broken, sink([]))).rejects.toThrow("disk read failed");
  });
});

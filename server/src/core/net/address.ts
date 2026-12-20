import { BlockList, isIPv4, isIPv6 } from "node:net";

// Every range a user-supplied link must never reach: this host, private networks, link-local
// (cloud metadata), carrier-grade NAT, documentation and benchmark ranges, multicast, reserved.
const BLOCKED_V4: readonly [string, number][] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];

// IPv4-compatible (::/96), NAT64, 6to4 and Teredo can all carry an IPv4 address inside, so they
// are refused whole rather than unpacked.
const BLOCKED_V6: readonly [string, number][] = [
  ["::", 96],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 32],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
];

const blocked = new BlockList();
for (const [network, prefix] of BLOCKED_V4) blocked.addSubnet(network, prefix, "ipv4");
for (const [network, prefix] of BLOCKED_V6) blocked.addSubnet(network, prefix, "ipv6");

const HEXTETS = 8;
const MAPPED_PREFIX = [0, 0, 0, 0, 0, 0xffff];

function hextetsOf(address: string): number[] | null {
  let text = address.toLowerCase();
  const zone = text.indexOf("%");
  if (zone !== -1) text = text.slice(0, zone);
  const tail: number[] = [];
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (dotted?.[1] !== undefined) {
    const octets = dotted[1].split(".").map(Number);
    tail.push(
      ((octets[0] ?? 0) << 8) | (octets[1] ?? 0),
      ((octets[2] ?? 0) << 8) | (octets[3] ?? 0),
    );
    text = text.slice(0, -dotted[1].length) + "0:0";
  }
  const [head = "", rest] = text.split("::");
  const left = head === "" ? [] : head.split(":");
  const right = rest === undefined || rest === "" ? [] : rest.split(":");
  const missing = HEXTETS - left.length - right.length;
  if (missing < 0 || (rest === undefined && missing !== 0)) return null;
  const parts = [...left, ...Array.from({ length: missing }, () => "0"), ...right].map((part) =>
    Number.parseInt(part, 16),
  );
  if (tail.length === 2) parts.splice(6, 2, ...tail);
  return parts.some((part) => Number.isNaN(part)) ? null : parts;
}

// The IPv4 address inside ::ffff:a.b.c.d, in any spelling, else null.
function mappedIPv4(address: string): string | null {
  const parts = hextetsOf(address);
  if (parts === null || !MAPPED_PREFIX.every((value, index) => parts[index] === value)) {
    return null;
  }
  const high = parts[6] ?? 0;
  const low = parts[7] ?? 0;
  return [high >> 8, high & 0xff, low >> 8, low & 0xff].join(".");
}

// True only for an address a public download may connect to.
export function isPublicAddress(address: string): boolean {
  if (isIPv4(address)) return !blocked.check(address, "ipv4");
  if (!isIPv6(address)) return false;
  const mapped = mappedIPv4(address);
  if (mapped !== null) return !blocked.check(mapped, "ipv4");
  return !blocked.check(address.split("%")[0] ?? address, "ipv6");
}

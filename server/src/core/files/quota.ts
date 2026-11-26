export function wouldExceedQuota(
  usedBytes: number,
  incomingBytes: number,
  quotaBytes: number,
): boolean {
  return usedBytes + incomingBytes > quotaBytes;
}

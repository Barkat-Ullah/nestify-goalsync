import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Constant-time string comparison resistant to timing and length side-channel
 * attacks. Hashing both inputs to 32-byte SHA-256 digests guarantees equal
 * buffer lengths for `timingSafeEqual`.
 */
export function safeCompareStrings(
  provided: string,
  expected: string,
): boolean {
  const providedDigest = createHash('sha256').update(provided).digest();
  const expectedDigest = createHash('sha256').update(expected).digest();
  return timingSafeEqual(providedDigest, expectedDigest);
}

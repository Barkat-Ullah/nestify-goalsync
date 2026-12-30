import {
  createHash,
  randomBytes,
  randomInt,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const KEY_LENGTH = 64;

/**
 * Hashes a plaintext password using Node's built-in scrypt with a random
 * 16-byte salt. Format: `<saltHex>:<derivedKeyHex>`.
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const derivedKey = (await scrypt(password, salt, KEY_LENGTH)) as Buffer;
  return `${salt}:${derivedKey.toString('hex')}`;
}

/**
 * Verifies a plaintext password against a stored `<saltHex>:<derivedKeyHex>`
 * scrypt hash using constant-time comparison.
 */
export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 2) {
    return false;
  }

  const [salt, keyHex] = parts;
  if (!salt || !keyHex) {
    return false;
  }

  const storedKey = Buffer.from(keyHex, 'hex');
  const derivedKey = (await scrypt(password, salt, storedKey.length)) as Buffer;
  if (storedKey.length !== derivedKey.length) {
    return false;
  }

  return timingSafeEqual(storedKey, derivedKey);
}

/**
 * Generates a cryptographically secure numeric OTP string (default 5 digits).
 */
export function generateNumericOtp(digits = 5): string {
  const min = 10 ** (digits - 1);
  const max = 10 ** digits;
  return String(randomInt(min, max));
}

/**
 * Computes a deterministic SHA-256 hex digest for storing OTPs and refresh
 * tokens safely in PostgreSQL.
 */
export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

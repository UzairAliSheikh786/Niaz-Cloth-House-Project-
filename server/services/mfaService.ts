import crypto from 'crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;
const TOTP_WINDOW_STEPS = 1; // +/- 30s tolerance for clock drift

export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < buffer.length; i += 1) {
    value = (value << 8) | buffer[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/=+$/g, '').replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < cleaned.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/**
 * Generates a cryptographically secure 160-bit Base32 TOTP secret.
 */
export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

export function buildOtpAuthUri(accountName: string, secret: string, issuer = 'Niaz Cloth House'): string {
  const encIssuer = encodeURIComponent(issuer);
  const encAccount = encodeURIComponent(accountName);
  return `otpauth://totp/${encIssuer}:${encAccount}?secret=${encodeURIComponent(secret)}&issuer=${encIssuer}&algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TOTP_PERIOD_SECONDS}`;
}

export function computeTotpCode(secret: string, stepCounter: number): string {
  const key = base32Decode(secret);
  const counterBuf = Buffer.alloc(8);
  let counter = Math.floor(stepCounter);
  for (let i = 7; i >= 0; i -= 1) {
    counterBuf[i] = counter & 0xff;
    counter = Math.floor(counter / 256);
  }
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  const otp = binary % Math.pow(10, TOTP_DIGITS);
  return String(otp).padStart(TOTP_DIGITS, '0');
}

export function verifyTotpCode(
  secret: string,
  providedCode: string,
  options: { nowMs?: number; lastUsedStep?: number } = {}
): { valid: boolean; matchedStep?: number; replayed?: boolean } {
  const cleanCode = String(providedCode || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) {
    return { valid: false };
  }
  const nowMs = options.nowMs ?? Date.now();
  const currentStep = Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS);
  const providedBuf = Buffer.from(cleanCode, 'utf8');

  for (let delta = -TOTP_WINDOW_STEPS; delta <= TOTP_WINDOW_STEPS; delta += 1) {
    const step = currentStep + delta;
    if (step < 0) continue;
    const expected = computeTotpCode(secret, step);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (
      providedBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
      if (typeof options.lastUsedStep === 'number' && step <= options.lastUsedStep) {
        return { valid: false, replayed: true };
      }
      return { valid: true, matchedStep: step };
    }
  }
  return { valid: false };
}

function deriveEncryptionKey(rawKeyMaterial: string): Buffer {
  return crypto
    .createHmac('sha256', 'nch-1970-mfa-secret-encryption-v1')
    .update(rawKeyMaterial, 'utf8')
    .digest();
}

/**
 * Encrypts a TOTP secret at rest using AES-256-GCM.
 */
export function encryptMfaSecret(plainSecret: string, keyMaterial: string): string {
  if (!keyMaterial) {
    throw new Error('MFA encryption key material is required.');
  }
  const key = deriveEncryptionKey(keyMaterial);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plainSecret, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('base64url')}:${authTag.toString('base64url')}:${ciphertext.toString('base64url')}`;
}

/**
 * Decrypts a TOTP secret stored at rest using AES-256-GCM.
 */
export function decryptMfaSecret(encrypted: string, keyMaterial: string): string {
  if (!keyMaterial) {
    throw new Error('MFA encryption key material is required.');
  }
  const parts = String(encrypted || '').split(':');
  if (parts.length !== 5 || parts[0] !== 'enc' || parts[1] !== 'v1') {
    throw new Error('Invalid encrypted MFA secret format.');
  }
  const [, , ivB64, tagB64, dataB64] = parts;
  const key = deriveEncryptionKey(keyMaterial);
  const iv = Buffer.from(ivB64, 'base64url');
  const authTag = Buffer.from(tagB64, 'base64url');
  const ciphertext = Buffer.from(dataB64, 'base64url');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

function normalizeRecoveryCode(code: string): string {
  return String(code || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

/**
 * Generates single-use CSPRNG recovery codes and their salted SHA-256 hashes.
 */
export function generateRecoveryCodes(count = 8): { plainCodes: string[]; hashedCodes: string[] } {
  const plainCodes: string[] = [];
  const hashedCodes: string[] = [];
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // unambiguous chars

  for (let i = 0; i < count; i += 1) {
    const bytes = crypto.randomBytes(12);
    let raw = '';
    for (let j = 0; j < 12; j += 1) {
      raw += alphabet[bytes[j] % alphabet.length];
    }
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
    plainCodes.push(formatted);
    hashedCodes.push(hashRecoveryCode(formatted));
  }
  return { plainCodes, hashedCodes };
}

export function hashRecoveryCode(plainCode: string): string {
  const normalized = normalizeRecoveryCode(plainCode);
  const salt = crypto.randomBytes(16).toString('hex');
  const digest = crypto.createHash('sha256').update(`${salt}:${normalized}`, 'utf8').digest('hex');
  return `rc:sha256:${salt}:${digest}`;
}

/**
 * Matches a provided recovery code against stored hashes using timing-safe comparison.
 * Returns the matched index so the caller can remove it atomically (single-use).
 */
export function findMatchingRecoveryCodeIndex(plainCode: string, storedHashes: string[]): number {
  const normalized = normalizeRecoveryCode(plainCode);
  if (normalized.length < 8) return -1;

  let matchedIndex = -1;
  for (let i = 0; i < storedHashes.length; i += 1) {
    const entry = storedHashes[i];
    const parts = entry.split(':');
    if (parts.length !== 4 || parts[0] !== 'rc' || parts[1] !== 'sha256') continue;
    const [, , salt, expectedHex] = parts;
    const actualDigest = crypto.createHash('sha256').update(`${salt}:${normalized}`, 'utf8').digest();
    const expectedDigest = Buffer.from(expectedHex, 'hex');
    if (
      actualDigest.length === expectedDigest.length &&
      crypto.timingSafeEqual(actualDigest, expectedDigest)
    ) {
      matchedIndex = i;
    }
  }
  return matchedIndex;
}

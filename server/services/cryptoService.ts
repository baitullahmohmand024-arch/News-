import crypto from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // 96-bit NIST recommended IV for GCM
const VERSION_PREFIX = 'v1';

function deriveKeyFromEnv(): Buffer | null {
  const raw = process.env.TOKEN_ENCRYPTION_KEY?.trim();
  if (!raw) return null;

  // 64-character hex string -> exact 32 bytes
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }

  // Standard 32-byte base64 string (44 chars)
  const b64 = Buffer.from(raw, 'base64');
  if (b64.length === 32 && b64.toString('base64').replace(/=+$/, '') === raw.replace(/=+$/, '')) {
    return b64;
  }

  // Require at least 24 characters for arbitrary high-entropy secrets, normalized via SHA-256
  if (raw.length >= 24) {
    return crypto.createHash('sha256').update(raw, 'utf8').digest();
  }

  return null;
}

export function isEncryptionConfigured(): boolean {
  return deriveKeyFromEnv() !== null;
}

export function encryptSecret(plaintext: string): string {
  const key = deriveKeyFromEnv();
  if (!key) {
    throw new Error(
      'TOKEN_ENCRYPTION_KEY is not configured (or shorter than 24 chars). Set a 64-character hex secret in Settings > Secrets before storing Facebook tokens.',
    );
  }
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${VERSION_PREFIX}:${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecret(payload: string): string {
  const key = deriveKeyFromEnv();
  if (!key) {
    throw new Error('TOKEN_ENCRYPTION_KEY is missing in server secrets; stored Facebook credentials cannot be decrypted.');
  }

  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== VERSION_PREFIX) {
    throw new Error('Stored credential envelope format is invalid.');
  }

  const iv = Buffer.from(parts[1], 'base64');
  const authTag = Buffer.from(parts[2], 'base64');
  const ciphertext = Buffer.from(parts[3], 'base64');

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export const ENCRYPTION_VERSION = 'aes-256-gcm-v1';

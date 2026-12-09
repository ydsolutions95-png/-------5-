import crypto from 'crypto';

export interface EncryptedPayloadEnvelope {
  v: 1;
  alg: 'aes-256-gcm';
  kdf: 'scrypt';
  saltB64: string;
  ivB64: string;
  tagB64: string;
  ciphertextB64: string;
  plaintextSha256: string;
  envelopeSha256: string;
}

let ephemeralServerCryptoSecret: string | null = null;

export function getServerEncryptionSecret(explicitSecret?: string): string {
  if (explicitSecret && explicitSecret.trim().length >= 8) {
    return explicitSecret.trim();
  }
  const envSecret = process.env.BACKUP_ENCRYPTION_KEY?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'FATAL SECURITY ERROR: BACKUP_ENCRYPTION_KEY (>=16 chars) or explicit passphrase is required in production.'
    );
  }
  if (envSecret && envSecret.length >= 8) {
    return envSecret;
  }
  if (!ephemeralServerCryptoSecret) {
    ephemeralServerCryptoSecret = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralServerCryptoSecret;
}

export function computeSha256HexServer(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

function deriveAesKey(passphrase: string, salt: Buffer): Buffer {
  return crypto.scryptSync(passphrase, salt, 32, { N: 16384, r: 8, p: 1 });
}

/**
 * Encrypts plaintext UTF-8 string using real AES-256-GCM authenticated encryption
 * with per-payload random 16-byte salt and random 12-byte IV.
 */
export function encryptPayloadAes256Gcm(
  plaintext: string,
  passphrase?: string
): EncryptedPayloadEnvelope {
  const keyMaterial = getServerEncryptionSecret(passphrase);
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = deriveAesKey(keyMaterial, salt);

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const plaintextSha256 = computeSha256HexServer(plaintext);
  const saltB64 = salt.toString('base64');
  const ivB64 = iv.toString('base64');
  const tagB64 = authTag.toString('base64');
  const ciphertextB64 = encrypted.toString('base64');

  const envelopeSha256 = computeSha256HexServer(
    `${saltB64}.${ivB64}.${tagB64}.${ciphertextB64}.${plaintextSha256}`
  );

  return {
    v: 1,
    alg: 'aes-256-gcm',
    kdf: 'scrypt',
    saltB64,
    ivB64,
    tagB64,
    ciphertextB64,
    plaintextSha256,
    envelopeSha256,
  };
}

/**
 * Decrypts and authenticates an AES-256-GCM envelope.
 * Rejects wrong passphrases, truncated envelopes, modified ciphertext, or tampered auth tags.
 */
export function decryptPayloadAes256Gcm(
  envelope: EncryptedPayloadEnvelope,
  passphrase?: string
): string {
  if (!envelope || envelope.alg !== 'aes-256-gcm' || envelope.v !== 1) {
    throw new Error('صيغة الغلاف المشفر غير مدعومة.');
  }
  const expectedEnvelopeHash = computeSha256HexServer(
    `${envelope.saltB64}.${envelope.ivB64}.${envelope.tagB64}.${envelope.ciphertextB64}.${envelope.plaintextSha256}`
  );
  if (expectedEnvelopeHash !== envelope.envelopeSha256) {
    throw new Error('فشل التحقق من سلامة الغلاف المشفر (Envelope Checksum Mismatch).');
  }

  const keyMaterial = getServerEncryptionSecret(passphrase);
  const salt = Buffer.from(envelope.saltB64, 'base64');
  const iv = Buffer.from(envelope.ivB64, 'base64');
  const tag = Buffer.from(envelope.tagB64, 'base64');
  const ciphertext = Buffer.from(envelope.ciphertextB64, 'base64');
  const key = deriveAesKey(keyMaterial, salt);

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');

  if (computeSha256HexServer(decrypted) !== envelope.plaintextSha256) {
    throw new Error('فشل التحقق من بصمة SHA-256 للبيانات بعد فك التشفير.');
  }

  return decrypted;
}

/**
 * Server-side password hashing (scrypt + 16-byte random salt + timing-safe verification).
 */
export function hashPasswordScrypt(password: string, existingSalt?: string): {
  hash: string;
  salt: string;
} {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPasswordScrypt(password: string, storedHash: string, salt: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(storedHash, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

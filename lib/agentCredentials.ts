import { createCipheriv, createDecipheriv, randomBytes } from "crypto";

export interface VendorCredentials {
  username: string;
  password: string;
}

interface StoredCredentials {
  iv: string;
  ciphertext: string;
  authTag: string;
}

function getKey(): Buffer {
  const hex = process.env.AGENT_CREDENTIAL_ENCRYPTION_KEY;
  if (!hex || hex.length !== 64) {
    throw new Error("AGENT_CREDENTIAL_ENCRYPTION_KEY must be a 64-char hex string (32 bytes)");
  }
  return Buffer.from(hex, "hex");
}

export function encryptCredentials(creds: VendorCredentials): StoredCredentials {
  const key = getKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const plaintext = JSON.stringify(creds);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    iv: iv.toString("hex"),
    ciphertext: ciphertext.toString("hex"),
    authTag: authTag.toString("hex"),
  };
}

export function decryptCredentials(stored: StoredCredentials): VendorCredentials {
  const key = getKey();
  const iv = Buffer.from(stored.iv, "hex");
  const ciphertext = Buffer.from(stored.ciphertext, "hex");
  const authTag = Buffer.from(stored.authTag, "hex");
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(plaintext.toString("utf8")) as VendorCredentials;
}

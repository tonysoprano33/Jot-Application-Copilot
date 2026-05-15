import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const SECRET_PREFIX = "enc:v1";
const SECRET_FOLDER = path.resolve(process.cwd(), ".local");
const SECRET_FILE = path.join(SECRET_FOLDER, "automation-secret.key");

let cachedKey: Buffer | null = null;

export function encryptSecret(value: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    return "";
  }

  if (looksEncrypted(trimmed)) {
    return trimmed;
  }

  const key = getSecretKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(trimmed, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${SECRET_PREFIX}:${iv.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

export function decryptSecret(value: string | null | undefined) {
  if (!value) {
    return "";
  }

  if (!looksEncrypted(value)) {
    return value;
  }

  const [, , ivPart = "", tagPart = "", payloadPart = ""] = value.split(":");
  if (!ivPart || !tagPart || !payloadPart) {
    return "";
  }

  try {
    const key = getSecretKey();
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(ivPart, "base64url"),
    );
    decipher.setAuthTag(Buffer.from(tagPart, "base64url"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(payloadPart, "base64url")),
      decipher.final(),
    ]);

    return decrypted.toString("utf8");
  } catch {
    return "";
  }
}

export function looksEncrypted(value: string | null | undefined) {
  return typeof value === "string" && value.startsWith(`${SECRET_PREFIX}:`);
}

function getSecretKey() {
  if (cachedKey) {
    return cachedKey;
  }

  if (!existsSync(SECRET_FOLDER)) {
    mkdirSync(SECRET_FOLDER, { recursive: true });
  }

  let secretValue = process.env.AUTO_APPLY_SECRET_KEY?.trim() ?? "";
  if (!secretValue) {
    if (!existsSync(SECRET_FILE)) {
      writeFileSync(SECRET_FILE, randomBytes(32).toString("hex"), "utf8");
    }

    secretValue = readFileSync(SECRET_FILE, "utf8").trim();
  }

  cachedKey = createHash("sha256").update(secretValue).digest();
  return cachedKey;
}

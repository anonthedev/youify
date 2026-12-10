import { describe, expect, it } from "vitest";
import crypto from "crypto";
import {
  decryptSecret,
  encryptSecret,
  generatePkcePair,
  signPayload,
  verifySignedPayload,
} from "@/lib/crypto";

describe("crypto utilities", () => {
  const key = "super-secret-test-encryption-key-32bytes";

  it("encrypts and decrypts secrets with AES-256-GCM", () => {
    const plaintext = "BQA-spotify-access-token-1234567890";
    const cipher1 = encryptSecret(plaintext, key);
    const cipher2 = encryptSecret(plaintext, key);

    expect(cipher1).not.toEqual(plaintext);
    // Random IV ensures different ciphertexts for identical plaintexts
    expect(cipher1).not.toEqual(cipher2);
    expect(decryptSecret(cipher1, key)).toEqual(plaintext);
    expect(decryptSecret(cipher2, key)).toEqual(plaintext);
  });

  it("rejects tampered ciphertexts", () => {
    const cipher = encryptSecret("secret-refresh-token", key);
    const tampered = cipher.slice(0, -4) + "AAAA";
    expect(() => decryptSecret(tampered, key)).toThrow();
  });

  it("signs and verifies session payloads with timing-safe HMAC", () => {
    const payload = JSON.stringify({ uid: "usr_abc123", iat: 1700000000 });
    const signed = signPayload(payload, key);

    expect(verifySignedPayload(signed, key)).toEqual(payload);
    expect(verifySignedPayload(signed + "x", key)).toBeNull();
    expect(verifySignedPayload(signed, "wrong-secret")).toBeNull();
  });

  it("generates valid RFC 7636 S256 PKCE pairs", () => {
    const { codeVerifier, codeChallenge } = generatePkcePair();
    const expected = crypto
      .createHash("sha256")
      .update(codeVerifier)
      .digest("base64url");
    expect(codeChallenge).toEqual(expected);
  });
});

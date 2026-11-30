import { randomInt } from "crypto";

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** 8-character random alphanumeric token (cryptographically random). */
export function newTrackingToken(): string {
  let t = "";
  for (let i = 0; i < 8; i++) t += ALPHABET[randomInt(ALPHABET.length)];
  return t;
}

export const isTrackingToken = (v: string) => /^[a-z0-9]{8}$/i.test(v);

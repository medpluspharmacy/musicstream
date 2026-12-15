import { HttpError } from "./http-error.js";
import type { BlockKind } from "../models/BlocklistEntry.js";

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Hostname labels: letters, digits and inner hyphens, at least two labels.
const DOMAIN_RE = /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TLD_ONLY_RE = /\.[0-9]+$/;

/**
 * Turns what an admin typed into a stored value: "@Example.com", "*.example.com"
 * and "https://example.com/" all become "example.com".
 */
export function normalizeBlockValue(kind: unknown, raw: unknown): { kind: BlockKind; value: string } {
  if (kind !== "domain" && kind !== "email") throw new HttpError(400, "Choose a domain or an email address to block");
  let value = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (kind === "email") {
    if (value.length > 254 || !EMAIL_RE.test(value)) throw new HttpError(400, "Enter a valid email address, e.g. name@example.com");
    return { kind, value };
  }
  value = value.replace(/^[a-z]+:\/\//, "").replace(/[/?#].*$/, "").replace(/^\*\./, "").replace(/^@/, "").replace(/\.$/, "");
  if (!DOMAIN_RE.test(value) || TLD_ONLY_RE.test(value)) throw new HttpError(400, "Enter a domain like example.com");
  return { kind, value };
}

/** The part of an email after "@". */
export function emailDomain(email: string) {
  return email.slice(email.lastIndexOf("@") + 1).toLowerCase();
}

/** "a.b.example.com" → ["a.b.example.com", "b.example.com", "example.com"]: blocking a domain covers its subdomains. */
export function domainCandidates(email: string) {
  const parts = emailDomain(email).split(".");
  const out: string[] = [];
  for (let i = 0; i < parts.length - 1; i++) out.push(parts.slice(i).join("."));
  return out;
}

/** True when `email` is matched by one of `entries`. */
export function matches(email: string, entries: { kind: BlockKind; value: string }[]) {
  const e = email.trim().toLowerCase();
  const domains = new Set(domainCandidates(e));
  return entries.some(x => (x.kind === "email" ? x.value === e : domains.has(x.value)));
}

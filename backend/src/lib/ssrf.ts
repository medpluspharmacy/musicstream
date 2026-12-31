import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { HttpError } from "./http-error.js";

/**
 * Guards server-side requests to admin-entered addresses (AzuraCast, storage)
 * from reaching the server's own network: cloud metadata, localhost, or
 * private ranges. The host is resolved and every address it points at is checked.
 *
 * Link-local (169.254.x.x, where cloud metadata lives) is always refused.
 * Private and loopback addresses are refused too unless
 * ALLOW_PRIVATE_INTEGRATION_HOSTS=true, for an AzuraCast or storage server on
 * the same private network.
 */

const ALWAYS = new BlockList();
ALWAYS.addSubnet("0.0.0.0", 8, "ipv4");
ALWAYS.addSubnet("169.254.0.0", 16, "ipv4"); // link-local, cloud metadata
ALWAYS.addSubnet("224.0.0.0", 4, "ipv4"); // multicast
ALWAYS.addSubnet("240.0.0.0", 4, "ipv4"); // reserved, broadcast
ALWAYS.addAddress("::", "ipv6");
ALWAYS.addSubnet("fe80::", 10, "ipv6"); // link-local
ALWAYS.addSubnet("ff00::", 8, "ipv6"); // multicast
ALWAYS.addAddress("fd00:ec2::254", "ipv6"); // AWS metadata

const PRIVATE = new BlockList();
PRIVATE.addSubnet("10.0.0.0", 8, "ipv4");
PRIVATE.addSubnet("100.64.0.0", 10, "ipv4"); // carrier-grade NAT
PRIVATE.addSubnet("127.0.0.0", 8, "ipv4");
PRIVATE.addSubnet("172.16.0.0", 12, "ipv4");
PRIVATE.addSubnet("192.168.0.0", 16, "ipv4");
PRIVATE.addSubnet("198.18.0.0", 15, "ipv4");
PRIVATE.addAddress("::1", "ipv6");
PRIVATE.addSubnet("fc00::", 7, "ipv6"); // unique local

const allowPrivate = () => process.env.ALLOW_PRIVATE_INTEGRATION_HOSTS === "true";

/** Whether one IP address may be contacted. IPv4-mapped IPv6 is checked as IPv4. */
export function isAllowedAddress(address: string, privateOk = allowPrivate()) {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  const ip = mapped ? mapped[1] : address;
  const family = isIP(ip) === 6 ? "ipv6" : "ipv4";
  if (ALWAYS.check(ip, family)) return false;
  if (!privateOk && PRIVATE.check(ip, family)) return false;
  return true;
}

/** Throws unless every address `hostname` resolves to may be contacted. */
export async function assertPublicHost(hostname: string, what: string) {
  const host = hostname.replace(/^\[|\]$/g, "");
  if (host === "metadata.google.internal") throw new HttpError(400, `That ${what} address isn't allowed`);
  let addresses: { address: string }[];
  try {
    addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new HttpError(400, `Couldn't find the ${what} server. Check the address.`);
  }
  if (!addresses.length || addresses.some(a => !isAllowedAddress(a.address))) {
    throw new HttpError(400, `That ${what} address points at a private or internal network, which isn't allowed`);
  }
}

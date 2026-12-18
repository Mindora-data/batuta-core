import { describe, expect, it } from "vitest";
import { assertResolvedPublicHttpsUrl, isBlockedIp, UnsafeUrlError, type HostLookup } from "@/lib/ssrf";

function lookupOf(...addresses: string[]): HostLookup {
  return async () => addresses.map((address) => ({ address }));
}

const HOST = "https://llm.example.com/v1";

describe("resolved public URLs", () => {
  it("accepts a hostname that resolves only to public addresses", async () => {
    const seen: string[] = [];
    const lookup: HostLookup = async (hostname) => {
      seen.push(hostname);
      return [{ address: "93.184.216.34" }, { address: "2001:4860:4860::8888" }];
    };
    await expect(assertResolvedPublicHttpsUrl(`${HOST}/`, lookup)).resolves.toBe("https://llm.example.com/v1");
    expect(seen).toEqual(["llm.example.com"]);
  });

  it("rejects private, loopback, link-local, CGNAT, and mapped answers", async () => {
    const blocked = [
      "127.0.0.1",
      "10.1.2.3",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.9",
      "169.254.169.254",
      "100.64.0.1",
      "100.127.255.1",
      "0.0.0.0",
      "224.0.0.1",
      "::1",
      "::",
      "fc00::1",
      "fd12:3456::1",
      "fe80::1",
      "::ffff:127.0.0.1",
      "::ffff:10.0.0.8",
      "::ffff:7f00:1",
      "::ffff:a9fe:a9fe",
    ];
    for (const address of blocked) {
      expect(isBlockedIp(address)).toBe(true);
      await expect(assertResolvedPublicHttpsUrl(HOST, lookupOf(address))).rejects.toBeInstanceOf(UnsafeUrlError);
    }
  });

  it("rejects a mixed answer when any address is private", async () => {
    await expect(assertResolvedPublicHttpsUrl(HOST, lookupOf("93.184.216.34", "10.0.0.4"))).rejects.toMatchObject({ reason: "host" });
  });

  it("fails closed when DNS returns nothing or throws", async () => {
    await expect(assertResolvedPublicHttpsUrl(HOST, async () => [])).rejects.toMatchObject({ reason: "host" });
    await expect(assertResolvedPublicHttpsUrl(HOST, async () => {
      throw new Error("ENOTFOUND");
    })).rejects.toMatchObject({ reason: "host" });
  });

  it("does not look up an address that is already a literal", async () => {
    const lookup = async () => {
      throw new Error("should not be called");
    };
    await expect(assertResolvedPublicHttpsUrl("https://93.184.216.34/v1", lookup)).resolves.toBe("https://93.184.216.34/v1");
    await expect(assertResolvedPublicHttpsUrl("https://127.0.0.1/v1", lookup)).rejects.toMatchObject({ reason: "host" });
  });
});

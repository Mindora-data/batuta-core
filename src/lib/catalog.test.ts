import { describe, expect, it } from "vitest";
import { readyAccounts } from "@/lib/catalog";
import { CATALOG_IDS, type ServerKeyFlags } from "@/lib/types";

function serverKeys(on: string[]): ServerKeyFlags {
  const flags = {} as ServerKeyFlags;
  for (const id of CATALOG_IDS) flags[id] = on.includes(id);
  return flags;
}

describe("readyAccounts", () => {
  it("counts a server key in local mode and ignores it when cloud mode is on", () => {
    const accounts = [{ id: "gemini", provider: "gemini" as const, model: "gemini-2.5-flash" }];
    const secrets = { gemini: "stored-user-key" };
    const flags = serverKeys(["openai", "gemini"]);

    const local = readyAccounts(accounts, secrets, flags);
    expect(local.map((account) => account.id)).toEqual(["openai", "gemini"]);

    const cloud = readyAccounts(accounts, secrets, flags, { cloudMode: true });
    expect(cloud.map((account) => account.id)).toEqual(["gemini"]);
    expect(cloud.some((account) => account.id === "openai")).toBe(false);

    const cloudWithoutUserKey = readyAccounts([], {}, flags, { cloudMode: true });
    expect(cloudWithoutUserKey).toEqual([]);
  });
});

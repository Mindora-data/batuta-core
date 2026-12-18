import { describe, expect, it } from "vitest";
import { buildZip, projectArchiveEntries, projectSlug, readZip, readZipBytes } from "@/lib/zip";

describe("project zip", () => {
  it("packs project files and general instructions into a slug named archive", () => {
    expect(projectSlug("Luna Tostada")).toBe("luna-tostada");
    expect(projectSlug("   ")).toBe("proyecto");
    const entries = projectArchiveEntries({
      files: [
        { name: "index.html", content: "<h1>Hola</h1>" },
        { name: "site.css", content: "h1{color:#0A0A0A}" },
      ],
      instructions: "Sé breve.",
    });
    const zip = readZip(buildZip(entries, new Date("2026-01-02T03:04:05Z")));
    expect(zip).toEqual([
      { name: "index.html", content: "<h1>Hola</h1>" },
      { name: "site.css", content: "h1{color:#0A0A0A}" },
      { name: "INSTRUCCIONES.md", content: "Sé breve." },
    ]);
  });

  it("omits the instructions file when they are empty", () => {
    const entries = projectArchiveEntries({ files: [{ name: "a.txt", content: "a" }], instructions: "  \n" });
    expect(entries.map((entry) => entry.name)).toEqual(["a.txt"]);
  });

  it("packs binary entries as the original bytes", () => {
    const bytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0x0d, 0x0a]);
    const entries = projectArchiveEntries({
      files: [
        { name: "foto.png", content: "", bytes },
        { name: "nota.txt", content: "hola" },
      ],
      instructions: "",
    });
    const packed = readZipBytes(buildZip(entries, new Date("2026-01-02T03:04:05Z")));
    expect(packed).toEqual([
      { name: "foto.png", data: bytes },
      { name: "nota.txt", data: new TextEncoder().encode("hola") },
    ]);
    expect(readZip(buildZip(entries, new Date("2026-01-02T03:04:05Z")))[1]?.content).toBe("hola");
  });
});

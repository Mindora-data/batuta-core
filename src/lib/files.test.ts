import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { buildZip, projectArchiveEntries, readZipBytes } from "@/lib/zip";
import {
  MAX_UPLOAD_BYTES,
  classifyUpload,
  modelViewOfFile,
  uploadTooLarge,
  zipEntryForStored,
  type ClassifiedFile,
} from "@/lib/files";
import type { ProjectFile } from "@/lib/types";

const PNG = Uint8Array.from(
  Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"),
);

function asProject(file: ClassifiedFile): ProjectFile {
  return {
    id: "f",
    name: file.name,
    content: file.content,
    updatedAt: 1,
    versions: [],
    ...(file.encoding === "base64" ? { encoding: "base64" as const } : {}),
    mimeType: file.mimeType,
    size: file.size,
    ...(file.extractedText ? { extractedText: file.extractedText } : {}),
  };
}

function pdfDocument(stream: Buffer, filter = ""): Uint8Array {
  const objects: Buffer[] = [
    Buffer.from("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n"),
    Buffer.from("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n"),
    Buffer.from(
      "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    ),
    Buffer.concat([
      Buffer.from(`4 0 obj\n<< /Length ${stream.length}${filter} >>\nstream\n`),
      stream,
      Buffer.from("\nendstream\nendobj\n"),
    ]),
    Buffer.from("5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n"),
  ];
  const header = Buffer.from("%PDF-1.4\n");
  const chunks: Buffer[] = [header];
  const offsets = [0];
  let cursor = header.length;
  for (const object of objects) {
    offsets.push(cursor);
    chunks.push(object);
    cursor += object.length;
  }
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let index = 1; index < offsets.length; index += 1) {
    xref += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`;
  }
  chunks.push(Buffer.from(`${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${cursor}\n%%EOF`));
  return new Uint8Array(Buffer.concat(chunks));
}

describe("file uploads", () => {
  it("stores text and code as editable UTF-8, including extensionless text", async () => {
    const samples = [
      "notas.md",
      "nota.txt",
      "app.js",
      "app.ts",
      "App.tsx",
      "View.jsx",
      "main.py",
      "proyecto.json",
      "index.html",
      "site.css",
      "datos.csv",
      "config.yaml",
      "config.yml",
      "feed.xml",
      "query.sql",
      "run.sh",
      ".env.example",
      "icon.svg",
      "LEEME",
    ];
    for (const name of samples) {
      const text = name.endsWith(".svg") ? `<svg xmlns="http://www.w3.org/2000/svg"><text>${name}</text></svg>` : `hola ${name}\n`;
      const file = await classifyUpload(name, new TextEncoder().encode(text));
      expect(file.encoding, name).toBe("utf8");
      expect(file.content, name).toContain(name);
      expect(file.size, name).toBe(new TextEncoder().encode(text).length);
      const view = modelViewOfFile(asProject(file), "es");
      expect(view, name).toBe(file.content);
    }
  });

  it("stores images as a data URL and keeps the bytes out of model text", async () => {
    const file = await classifyUpload("foto.png", PNG, "image/png");
    expect(file.encoding).toBe("base64");
    expect(file.mimeType).toBe("image/png");
    expect(file.size).toBe(PNG.byteLength);
    expect(file.content.startsWith("data:image/png;base64,")).toBe(true);
    const view = modelViewOfFile(asProject(file), "en");
    expect(view).toContain("foto.png");
    expect(view).toContain("image/png");
    expect(view).not.toContain("iVBORw0KGgo");
    expect(view).not.toContain("data:image");

    const packed = readZipBytes(
      buildZip(
        projectArchiveEntries({
          files: [zipEntryForStored(file)],
          instructions: "Sé breve.",
        }),
        new Date("2026-01-02T03:04:05Z"),
      ),
    );
    expect(packed[0]).toEqual({ name: "foto.png", data: PNG });
    expect(new TextDecoder().decode(packed[1]?.data ?? new Uint8Array())).toBe("Sé breve.");
  });

  it("stores other binaries as base64 and describes them without the payload", async () => {
    const bytes = Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0x10, 0x00]);
    const file = await classifyUpload("tabla.xlsx", bytes);
    expect(file.encoding).toBe("base64");
    expect(file.mimeType).toContain("spreadsheet");
    expect(Buffer.from(file.content, "base64")).toEqual(Buffer.from(bytes));
    const view = modelViewOfFile(asProject(file), "es");
    expect(view).toContain("tabla.xlsx");
    expect(view).toContain(file.mimeType);
    expect(view).not.toContain(file.content);

    const zip = await classifyUpload("paquete.zip", bytes);
    const packed = readZipBytes(buildZip(projectArchiveEntries({ files: [zipEntryForStored(zip)], instructions: "" })));
    expect(packed[0]?.data).toEqual(bytes);
  });

  it("extracts readable PDF text for the models and still packs the original bytes", async () => {
    const plain = pdfDocument(Buffer.from("BT\n/F1 12 Tf\n72 72 Td\n(Hello Batuta) Tj\nET\n"));
    const compressed = pdfDocument(deflateSync(Buffer.from("BT\n(Hola PDF) Tj\nET\n")), " /Filter /FlateDecode");
    const plainFile = await classifyUpload("nota.pdf", plain);
    const compressedFile = await classifyUpload("corto.pdf", compressed);
    expect(plainFile.encoding).toBe("base64");
    expect(plainFile.mimeType).toBe("application/pdf");
    expect(plainFile.extractedText).toContain("Hello Batuta");
    expect(compressedFile.extractedText).toContain("Hola PDF");

    const view = modelViewOfFile(asProject(plainFile), "en");
    expect(view).toContain("Hello Batuta");
    expect(view).toContain("nota.pdf");
    expect(view).not.toContain(plainFile.content.slice(0, 48));

    const packed = readZipBytes(buildZip(projectArchiveEntries({ files: [zipEntryForStored(plainFile)], instructions: "" })));
    expect(packed[0]?.data).toEqual(plain);

    const empty = await classifyUpload("vacio.pdf", new TextEncoder().encode("%PDF-1.4\n"));
    const emptyView = modelViewOfFile(asProject(empty), "es");
    expect(empty.extractedText).toBeUndefined();
    expect(emptyView).toContain("vacio.pdf");
    expect(emptyView).toContain("application/pdf");
    expect(emptyView).not.toContain(empty.content);
  });

  it("rejects files over 5 MB and treats null bytes as binary", async () => {
    expect(uploadTooLarge(MAX_UPLOAD_BYTES)).toBe(false);
    expect(uploadTooLarge(MAX_UPLOAD_BYTES + 1)).toBe(true);
    const binary = await classifyUpload("datos.bin", Uint8Array.from([65, 0, 66]));
    expect(binary.encoding).toBe("base64");
    const sniffed = await classifyUpload("notas", new TextEncoder().encode("texto libre\n"));
    expect(sniffed.encoding).toBe("utf8");
    expect(sniffed.content).toBe("texto libre\n");
  });
});

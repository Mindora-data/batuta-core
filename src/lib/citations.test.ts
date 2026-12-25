import { describe, expect, it } from "vitest";
import { findCitedFiles, findMissingFileReferences, scanCitations } from "@/lib/citations";

const files = [
  { name: "contrato.pdf" },
  { name: "docs/protocolo.md" },
  { name: "resultados_2026.csv" },
  { name: "Presupuesto final.xlsx" },
  { name: "notas.md" },
];

const names = (text: string, list = files) => findCitedFiles(text, list).map((item) => item.name);

describe("findCitedFiles", () => {
  it("finds plain file names, paths and bracketed names (ES)", () => {
    expect(names("Según contrato.pdf, la cláusula 3 cambia. Ver docs/protocolo.md y [resultados_2026.csv].")).toEqual([
      "contrato.pdf",
      "docs/protocolo.md",
      "resultados_2026.csv",
    ]);
  });

  it("finds a file by its base name when the path is stored (EN)", () => {
    expect(names("The protocol (protocolo.md) says otherwise.")).toEqual(["docs/protocolo.md"]);
  });

  it("matches names with spaces and ignores case", () => {
    expect(names("Revisa PRESUPUESTO FINAL.XLSX antes de firmar.")).toEqual(["Presupuesto final.xlsx"]);
  });

  it("deduplicates repeated mentions and keeps first-mention order", () => {
    expect(names("notas.md dice A; contrato.pdf dice B; notas.md repite A.")).toEqual(["notas.md", "contrato.pdf"]);
  });

  it("does not count web addresses", () => {
    expect(names("Fuente: https://example.com/contrato.pdf y www.x.org/docs/protocolo.md")).toEqual([]);
  });

  it("does not match inside longer names or other paths", () => {
    expect(names("Ver anticontrato.pdf, contrato.pdf.bak y otro/protocolo.md")).toEqual([]);
  });

  it("uses the full path when two files share a base name", () => {
    const list = [{ name: "a/datos.csv" }, { name: "b/datos.csv" }];
    expect(names("Compara b/datos.csv con lo anterior", list)).toEqual(["b/datos.csv"]);
    expect(names("Compara datos.csv con lo anterior", list)).toEqual([]);
  });

  it("only matches a name without extension when it is distinctive and wrapped", () => {
    expect(names("Los resultados_2026 muestran una subida.")).toEqual([]);
    expect(names("Los `resultados_2026` muestran una subida.")).toEqual(["resultados_2026.csv"]);
    expect(names("Lee las `notas` de la reunión.")).toEqual([]);
  });

  it("avoids false positives on short everyday words", () => {
    const list = [{ name: "plan.md" }, { name: "a.txt" }, { name: "datos.csv" }];
    expect(names("El plan de datos no cambia nada.", list)).toEqual([]);
    expect(names("Hay una a en cada fila.", list)).toEqual([]);
  });

  it("collects nearby page, section and table hints", () => {
    const [cited] = findCitedFiles("El precio sube un 8 % (contrato.pdf, p. 4, sección 2).", files);
    expect(cited?.name).toBe("contrato.pdf");
    expect(cited?.hints).toEqual(["p. 4", "sección 2"]);
    const [en] = findCitedFiles("See protocolo.md, page 7 and Table 3.", files);
    expect(en?.hints).toEqual(["page 7", "Table 3"]);
  });

  it("does not give one file the page hint of the next file", () => {
    const cited = findCitedFiles("- contrato.pdf fija 1.200 € (p. 4).\n- Presupuesto final.xlsx indica 1.350 €.", files);
    expect(cited.map((item) => [item.name, item.hints])).toEqual([
      ["contrato.pdf", ["p. 4"]],
      ["Presupuesto final.xlsx", []],
    ]);
  });

  it("returns nothing for empty text or no files", () => {
    expect(findCitedFiles("", files)).toEqual([]);
    expect(findCitedFiles("contrato.pdf", [])).toEqual([]);
  });
});

describe("findMissingFileReferences", () => {
  it("flags clearly formatted references to files that are not in the project", () => {
    expect(findMissingFileReferences("Como dice `anexo_b.pdf` y [informe.docx], falta algo.", files)).toEqual(["anexo_b.pdf", "informe.docx"]);
  });

  it("does not flag files that are in the project, by path or base name", () => {
    expect(findMissingFileReferences("`contrato.pdf`, `docs/protocolo.md`, [protocolo.md]", files)).toEqual([]);
  });

  it("ignores plain words, code and URLs", () => {
    expect(findMissingFileReferences("Usa `npm run build` y `x = 1`. Ver [la web](https://a.com/otro.pdf) y https://b.com/z.csv", files)).toEqual([]);
    expect(findMissingFileReferences("Menciona anexo.pdf sin formato de archivo.", files)).toEqual([]);
  });

  it("scanCitations returns both lists", () => {
    const scan = scanCitations("contrato.pdf contradice `anexo_b.pdf`.", files);
    expect(scan.cited.map((item) => item.name)).toEqual(["contrato.pdf"]);
    expect(scan.missing).toEqual(["anexo_b.pdf"]);
  });
});

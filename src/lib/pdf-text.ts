const MAX_EXTRACTED = 80_000;
const MAX_STREAMS = 40;

function latin1(bytes: Uint8Array): string {
  let out = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    out += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return out;
}

async function inflateZlib(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === "undefined" || data.length === 0) return null;
  try {
    const stream = new Blob([new Uint8Array(data)]).stream().pipeThrough(new DecompressionStream("deflate"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

function decodeLiteral(raw: string): string {
  let out = "";
  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index];
    if (char !== "\\") {
      out += char;
      continue;
    }
    const next = raw[index + 1];
    if (next === undefined) break;
    index += 1;
    if (next === "n") out += "\n";
    else if (next === "r") out += "\r";
    else if (next === "t") out += "\t";
    else if (next === "b") out += "\b";
    else if (next === "f") out += "\f";
    else if (next === "(" || next === ")" || next === "\\") out += next;
    else if (next === "\n") continue;
    else if (next === "\r") {
      if (raw[index + 1] === "\n") index += 1;
    } else if (next >= "0" && next <= "7") {
      let octal = next;
      for (let extra = 0; extra < 2; extra += 1) {
        const digit = raw[index + 1];
        if (!digit || digit < "0" || digit > "7") break;
        octal += digit;
        index += 1;
      }
      out += String.fromCharCode(parseInt(octal, 8));
    } else out += next;
  }
  if (out.charCodeAt(0) === 0xfe && out.charCodeAt(1) === 0xff) {
    let utf16 = "";
    for (let index = 2; index + 1 < out.length; index += 2) {
      utf16 += String.fromCharCode((out.charCodeAt(index) << 8) | out.charCodeAt(index + 1));
    }
    return utf16;
  }
  return out;
}

function decodeHex(raw: string): string {
  const hex = raw.replace(/\s+/g, "");
  if (!hex || hex.length % 2 !== 0 || !/^[0-9A-Fa-f]+$/.test(hex)) return "";
  const bytes = new Uint8Array(hex.length / 2);
  for (let index = 0; index < bytes.length; index += 1) bytes[index] = parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = "";
    for (let index = 2; index + 1 < bytes.length; index += 2) out += String.fromCharCode((bytes[index] << 8) | bytes[index + 1]);
    return out;
  }
  return new TextDecoder("latin1").decode(bytes);
}

function readLiteral(source: string, start: number): { text: string; next: number } | null {
  if (source[start] !== "(") return null;
  let raw = "";
  let depth = 1;
  for (let index = start + 1; index < source.length; index += 1) {
    const char = source[index];
    if (char === "\\") {
      raw += char;
      if (source[index + 1] !== undefined) {
        raw += source[index + 1];
        index += 1;
      }
      continue;
    }
    if (char === "(") {
      depth += 1;
      raw += char;
      continue;
    }
    if (char === ")") {
      depth -= 1;
      if (depth === 0) return { text: decodeLiteral(raw), next: index + 1 };
      raw += char;
      continue;
    }
    raw += char;
  }
  return null;
}

function stringsInBlock(block: string): string {
  const parts: string[] = [];
  for (let index = 0; index < block.length; index += 1) {
    if (block[index] === "(") {
      const literal = readLiteral(block, index);
      if (!literal) continue;
      parts.push(literal.text);
      index = literal.next - 1;
      continue;
    }
    if (block[index] === "<" && block[index + 1] !== "<") {
      const end = block.indexOf(">", index + 1);
      if (end === -1) break;
      const decoded = decodeHex(block.slice(index + 1, end));
      if (decoded) parts.push(decoded);
      index = end;
    }
  }
  return parts.join("");
}

function textFromStream(source: string): string {
  const blocks = [...source.matchAll(/BT([\s\S]*?)ET/g)].map((match) => stringsInBlock(match[1] ?? ""));
  return blocks.map((block) => block.trim()).filter(Boolean).join("\n");
}

function tidy(value: string): string {
  const cleaned = value
    .replace(/[^\S\n]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const letters = cleaned.replace(/[^0-9A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g, "");
  if (letters.length < 2) return "";
  return cleaned.slice(0, MAX_EXTRACTED);
}

async function streamText(bytes: Uint8Array, dict: string, data: Uint8Array): Promise<string> {
  if (/\/Subtype\s*\/Image/.test(dict) || /\/ImageMask/.test(dict)) return "";
  let decoded = data;
  if (/\/FlateDecode/.test(dict)) {
    const inflated = await inflateZlib(data);
    if (!inflated) return "";
    decoded = inflated;
  } else if (/\/Filter/.test(dict)) {
    return "";
  }
  return textFromStream(latin1(decoded));
}

/**
 * Pulls readable text from simple PDF content streams.
 * Compressed streams use the platform deflate decoder. Anything richer
 * (embedded fonts, images, other filters) is skipped so callers can
 * fall back to filename, type, and size.
 */
export async function extractPdfText(bytes: Uint8Array): Promise<string> {
  if (bytes.length < 8 || latin1(bytes.subarray(0, 5)) !== "%PDF-") return "";
  const source = latin1(bytes);
  const marker = /stream\r?\n/g;
  const parts: string[] = [];
  let match: RegExpExecArray | null;
  let seen = 0;
  while ((match = marker.exec(source)) && seen < MAX_STREAMS) {
    seen += 1;
    const start = match.index + match[0].length;
    const window = source.slice(Math.max(0, match.index - 500), match.index);
    const dictAt = window.lastIndexOf("<<");
    const dict = dictAt >= 0 ? window.slice(dictAt) : "";
    const lengthMatch = dict.match(/\/Length\s+(\d+)/);
    let end = start;
    if (lengthMatch) {
      end = start + Number(lengthMatch[1]);
    } else {
      const markerAt = source.indexOf("endstream", start);
      if (markerAt < 0) break;
      end = markerAt;
      if (source[end - 1] === "\n") end -= 1;
      if (source[end - 1] === "\r") end -= 1;
    }
    if (end <= start || end > bytes.length) continue;
    const text = await streamText(bytes, dict, bytes.subarray(start, end));
    if (text) parts.push(text);
    if (parts.join("\n").length >= MAX_EXTRACTED) break;
  }
  return tidy(parts.join("\n"));
}

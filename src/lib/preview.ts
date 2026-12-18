export type PreviewFile = {
  name: string;
  content: string;
};

function localName(href: string): string | null {
  const trimmed = href.trim();
  if (!trimmed || /^(?:[a-z]+:|\/\/)/i.test(trimmed)) return null;
  const path = trimmed.split("#")[0]?.split("?")[0] ?? "";
  if (!path || path.includes("..")) return null;
  const base = path.replace(/^\.\//, "").split("/").pop()?.trim() ?? "";
  return base || null;
}

function findFile(files: PreviewFile[], href: string): PreviewFile | null {
  const name = localName(href);
  if (!name) return null;
  return files.find((file) => file.name === name) ?? files.find((file) => file.name.toLowerCase() === name.toLowerCase()) ?? null;
}

function escapeStyle(content: string): string {
  return content.replace(/<\/style/gi, "<\\/style");
}

function escapeScript(content: string): string {
  return content.replace(/<\/script/gi, "<\\/script");
}

function isStylesheet(tag: string, href: string): boolean {
  if (/\brel\s*=\s*["'][^"']*icon/i.test(tag)) return false;
  if (/\brel\s*=\s*["'][^"']*stylesheet/i.test(tag)) return true;
  return /\.css(?:$|[?#])/i.test(href);
}

export function htmlFileNames(files: { name: string }[]): string[] {
  return files.filter((file) => /\.html?$/i.test(file.name)).map((file) => file.name);
}

export function preferredHtml(files: { name: string }[]): string | null {
  const names = htmlFileNames(files);
  return names.find((name) => /^index\.html?$/i.test(name)) ?? names[0] ?? null;
}

export function bundlePreview(htmlName: string, files: PreviewFile[]): string {
  const html = files.find((file) => file.name === htmlName)?.content ?? "";
  const withCss = html.replace(/<link\b[^>]*>/gi, (tag) => {
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (!href || !isStylesheet(tag, href)) return tag;
    const file = findFile(files, href);
    if (!file) return tag;
    return `<style>${escapeStyle(file.content)}</style>`;
  });
  return withCss.replace(/<script\b([^>]*)\bsrc\s*=\s*["']([^"']+)["'][^>]*>\s*<\/script>/gi, (tag, _attrs: string, src: string) => {
    const file = findFile(files, src);
    if (!file) return tag;
    return `<script>${escapeScript(file.content)}</script>`;
  });
}

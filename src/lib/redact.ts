const KEY_PATTERNS: RegExp[] = [
  /\bsk-[A-Za-z0-9_\-]{6,}\b/g,
  /\bsk-ant-[A-Za-z0-9_\-]{6,}\b/g,
  /\bAIza[0-9A-Za-z\-_]{8,}\b/g,
];

export function redactSecrets(input: string, secrets: string[]): string {
  let out = input;
  const unique = [...new Set(secrets.map((secret) => secret.trim()).filter((secret) => secret.length >= 8))];
  unique.sort((a, b) => b.length - a.length);
  for (const secret of unique) {
    out = out.split(secret).join("•••");
  }
  for (const pattern of KEY_PATTERNS) {
    out = out.replace(pattern, (match) => (match.startsWith("AIza") ? "AIza•••" : "sk-•••"));
  }
  out = out.replace(/((?:api[_-]?key|key|token)=)[^&\s]+/gi, "$1•••");
  return out;
}

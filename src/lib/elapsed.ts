/** «45 s» under a minute, «1 min 20 s» after, «2 min» on the minute. Same in Spanish and English. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  if (total < 60) return total + " s";
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return seconds === 0 ? minutes + " min" : minutes + " min " + seconds + " s";
}

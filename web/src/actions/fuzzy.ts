const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

export function fuzzyScore(query: string, text: string): number | null {
  const q = norm(query).replace(/\s+/g, '');
  if (!q) return 0;
  const t = norm(text);
  let from = 0;
  let streak = 0;
  let score = 0;
  for (const ch of q) {
    const i = t.indexOf(ch, from);
    if (i < 0) return null;
    streak = i === from ? streak + 1 : 0;
    const wordStart = i === 0 || t[i - 1] === ' ';
    score += 1 + streak * 2 + (wordStart ? 3 : 0);
    from = i + 1;
  }
  return score - (t.length - q.length) * 0.01;
}

/** Looks at the first 200 indented lines. Tabs win when most indented lines start with a tab. */
export function detectIndent(text: string, fallback: number): { tabs: boolean; size: number } {
  let tabs = 0;
  let spaces = 0;
  const widths = new Map<number, number>();
  let prev = 0;
  let seen = 0;
  for (const line of text.split('\n')) {
    if (seen >= 200) break;
    if (!line.trim()) continue;
    if (line.startsWith('\t')) {
      tabs++;
      seen++;
      continue;
    }
    const m = /^( +)\S/.exec(line);
    const width = m ? m[1].length : 0;
    if (m && line.trimStart().startsWith('*')) continue; // " * doc" inside block comments
    if (width > 0) {
      spaces++;
      seen++;
      const delta = Math.abs(width - prev);
      if (delta > 0) widths.set(delta, (widths.get(delta) ?? 0) + 1);
    }
    prev = width;
  }
  if (tabs > spaces) return { tabs: true, size: fallback };
  if (spaces === 0) return { tabs: false, size: fallback };
  let best = fallback;
  let count = 0;
  for (const [w, n] of widths) if ([2, 4, 8].includes(w) && n > count) { best = w; count = n; }
  return { tabs: false, size: best };
}

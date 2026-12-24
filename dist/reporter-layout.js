/* Measure and fit complete reporter headlines inside the space between branding. */
const ReporterLayout = (() => {
  // The three-row reference spans y=837..1107 at 1080 × 1350.
  // Allow one more line around the same midpoint when four rows are selected.
  const BOX = { x: 150, width: 780, top: 837, bottom: 1108 };
  const FOUR_ROWS = { ...BOX, top: 800, bottom: 1145 };
  const FAMILY = 'GhroobBoldRound, Tahoma, sans-serif';
  const trailingConnectors = new Set(['في','من','إلى','الى','على','عن','مع','بين','أو','و','ثم','أن','إن']);
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const widthOf = metrics => Math.max(metrics.width, (metrics.actualBoundingBoxLeft || 0) + (metrics.actualBoundingBoxRight || 0));

  function balance(words, count, measure, maxWidth) {
    const desired = measure(words.join(' ')) / count;
    if (Number.isFinite(maxWidth) && desired > maxWidth * 1.08 + measure(' ')) return null;
    const states = Array.from({ length: count + 1 }, () => Array(words.length + 1).fill(null));
    states[0][0] = { cost: 0, lines: [] };
    for (let row = 1; row <= count; row++) for (let end = row; end <= words.length - (count - row); end++) {
      for (let start = row - 1; start < end; start++) {
        const previous = states[row - 1][start]; if (!previous) continue;
        const line = words.slice(start, end).join(' '), width = measure(line);
        if (width > maxWidth) continue;
        // A one-word row cannot share excess width across word gaps. Keep
        // at least two words together when the headline and available width allow it.
        const orphan = end - start === 1 && words.length >= count * 2 ? desired ** 2 * 2 : 0;
        const connector = row < count && trailingConnectors.has(words[end - 1]) ? desired ** 2 * .35 : 0;
        const cost = previous.cost + (desired - width) ** 2 + orphan + connector;
        if (!states[row][end] || cost < states[row][end].cost) states[row][end] = { cost, lines: [...previous.lines, line] };
      }
    }
    return states[count][words.length]?.lines || null;
  }

  function fit(target, text, options = {}) {
    const source = String(text || '').trim();
    const words = source.split(/\s+/u).filter(Boolean);
    if (!words.length) return { lines: [], widths: [], fontSize: Number(options.fontSize) || 86, advance: 0, startY: 895, ascent: 0, descent: 0, box: BOX };
    const count = Math.min(Number(options.lineCount) === 4 ? 4 : 3, words.length);
    const written = source.split(/\r?\n/).map(line => line.trim().replace(/\s+/gu, ' ')).filter(Boolean);
    const manual = options.manual === true && written.length === count;
    const lineHeight = clamp(Number(options.lineHeight) || 1.4, 1.05, 1.6);
    const wantedFont = clamp(Number(options.fontSize) || 86, 8, 105);
    const box = count === 4 ? FOUR_ROWS : BOX;
    const height = box.bottom - box.top;

    function candidate(fontSize, unconstrained = false) {
      target.font = `${fontSize}px ${FAMILY}`;
      const cache = new Map();
      const measure = line => { if (!cache.has(line)) cache.set(line, widthOf(target.measureText(line))); return cache.get(line); };
      const lines = manual ? written : balance(words, count, measure, unconstrained ? Infinity : BOX.width);
      if (!lines) return null;
      const widths = lines.map(measure), metrics = lines.map(line => target.measureText(line));
      const ascent = Math.max(fontSize * .72, ...metrics.map(m => m.actualBoundingBoxAscent || 0));
      const descent = Math.max(fontSize * .22, ...metrics.map(m => m.actualBoundingBoxDescent || 0));
      // Use the actual neighboring rows for clearance. The highest and lowest
      // marks in a headline need not be stacked directly above one another.
      const clearance = metrics.slice(1).map((m, i) =>
        (metrics[i].actualBoundingBoxDescent ?? descent) + (m.actualBoundingBoxAscent ?? ascent) + fontSize * .03);
      const advance = Math.max(fontSize * lineHeight, ...clearance);
      const blockHeight = ascent + descent + (lines.length - 1) * advance;
      return { lines, widths, fontSize, advance, ascent, descent, blockHeight, box };
    }

    let result;
    let low = 8, high = Math.floor(wantedFont);
    while (low <= high) {
      const size = Math.floor((low + high) / 2), next = candidate(size);
      if (next && Math.max(...next.widths) <= BOX.width && next.blockHeight <= height) { result = next; low = size + 1; }
      else high = size - 1;
    }
    if (!result) {
      // Keep every word even for pasted article-length text; never slice lines.
      const base = candidate(8, true);
      const ratio = Math.min(1, BOX.width / Math.max(...base.widths), height / base.blockHeight);
      result = candidate(8 * ratio, true);
    }
    const earliest = box.top + result.ascent;
    const latest = box.bottom - result.descent - (result.lines.length - 1) * result.advance;
    result.startY = clamp((earliest + latest) / 2 + (Number(options.y) || 895) - 895, earliest, Math.max(earliest, latest));
    // Near-full, balanced lines should retain their natural silhouette. Short
    // headlines still use the full measure, including the final row.
    result.natural = result.widths.every(w => w >= box.width * .93);
    target.font = `${result.fontSize}px ${FAMILY}`;
    return result;
  }
  return { BOX, FAMILY, fit };
})();
if (typeof module !== 'undefined') module.exports = ReporterLayout;

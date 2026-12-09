/**
 * KM 360 replies are shown in the chat and read aloud, so they must be plain sentences:
 * no markdown bold/italics, headings, bullets, numbered lists, tables, links or emojis.
 * The model is asked for this; this removes whatever slips through.
 */
export function toSpokenText(text: string): string {
  if (!text) return '';
  let t = text.replace(/\r\n/g, '\n');
  t = t.replace(/```[\s\S]*?```/g, ' ');
  t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, '');
  t = t.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  t = t.replace(/(\*\*|__)(.+?)\1/g, '$2').replace(/(^|[^*\w])\*(?!\s)([^*\n]+?)\*(?!\w)/g, '$1$2');
  t = t.replace(/`([^`]*)`/g, '$1');
  t = t.replace(/^\s{0,3}#{1,6}\s*/gm, '');
  t = t.replace(/^\s*\|?\s*:?-{3,}.*$/gm, '').replace(/\|/g, ', ');
  t = t.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '');

  // Bullets and numbered items become sentences of one paragraph.
  const lines = t.split('\n').map((l) => l.trim());
  const out: string[] = [];
  for (const line of lines) {
    if (!line) { out.push(''); continue; }
    const item = line.match(/^(?:[-*•▪◦]|\d{1,2}[.)])\s+(.*)$/);
    if (item) {
      const sentence = item[1].trim();
      const ended = /[.!?।॥:]$/.test(sentence) ? sentence : `${sentence}.`;
      const prev = out.length - 1;
      if (prev >= 0 && out[prev] !== '') out[prev] = `${out[prev].replace(/:$/, '.')} ${ended}`;
      else out.push(ended);
    } else {
      out.push(line);
    }
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ').trim();
}

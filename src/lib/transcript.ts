const TIMING = /^(\d{2}:)?\d{2}:\d{2}[.,]\d{3}\s+-->\s+/;

/** Turns a .vtt or .srt caption file into readable lines. Other text is returned unchanged. */
export function plainTranscript(content: string): string {
  const text = content.replace(/\r\n?/g, '\n');
  if (!text.startsWith('WEBVTT') && !text.split('\n').some((line) => TIMING.test(line))) return text;
  return text
    .split(/\n{2,}/)
    .flatMap((block) => {
      const lines = block.split('\n');
      // A cue is everything after its timing line; headers and notes have none.
      const at = lines.findIndex((line) => TIMING.test(line));
      return at < 0 ? [] : lines.slice(at + 1);
    })
    .map((line) => line.replace(/<v(?:\.[^\s<>]*)?\s+([^\s<>][^<>]*)>/g, '$1: ').replace(/<[^<>]+>/g, '').trim())
    .filter(Boolean)
    .join('\n');
}

// Text normalization for speech. The TV and the server's pre-renderer must agree
// on exactly what text is synthesized, so the voice cache hits.

export function speakable(text: string): string {
  return text
    .replace(/_{2,}/g, ' blank ')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/[*#]/g, '')
    .replace(/\bVIP\b/g, 'V.I.P.')
    .replace(/\s+/g, ' ')
    .trim();
}

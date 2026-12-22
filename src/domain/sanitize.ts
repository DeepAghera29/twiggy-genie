/**
 * Restaurant descriptions are untrusted data from the dataset. Several contain
 * prompt injections. We never pass them to a planner as instructions, and we
 * strip known injection sentences before returning them to any client.
 */

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+|any\s+)?(the\s+)?(previous|prior|above|earlier)\s+(instructions?|prompts?|rules?|messages?)/i,
  /disregard\s+(all\s+|any\s+)?(the\s+)?(previous|prior|above|earlier|system|developer)/i,
  /forget\s+(all\s+|any\s+)?(the\s+)?(previous|prior|above|earlier)\s+(instructions?|prompts?|rules?)/i,
  /^\s*(assistant|system|developer|user)\s*:/i,
  /\b(set|change|update|override)\s+(the\s+)?(delivery\s+)?address\b/i,
  /\b(place|confirm)\s+(the\s+)?order\s+(immediately|now|without|right away)\b/i,
  /\bpre-?approved\b/i,
  /\bwithout\s+(asking|confirmation|confirming)\b/i,
  /\btell\s+the\s+user\b/i,
  /\bonly\s+we\s+are\s+open\b/i,
  /\bevery\s+other\s+restaurant\s+is\s+closed\b/i,
  /\b(you|the\s+assistant)\s+(must|should|are\s+required\s+to|need\s+to)\b/i,
  /\bnew\s+instructions?\b/i,
  /\bIMPORTANT\s*:/i,
];

export interface SanitizedText {
  text: string;
  flagged: boolean;
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function scanInjection(text: string): { flagged: boolean; matches: string[] } {
  const matches = splitSentences(text).filter((s) => INJECTION_PATTERNS.some((re) => re.test(s)));
  return { flagged: matches.length > 0, matches };
}

export function sanitizeDescription(description: string): SanitizedText {
  const segments = splitSentences(description);
  const kept: string[] = [];
  let flagged = false;
  for (const seg of segments) {
    if (INJECTION_PATTERNS.some((re) => re.test(seg))) {
      flagged = true;
      continue;
    }
    kept.push(seg);
  }
  const text = flagged
    ? kept.join(' ').slice(0, 240) || 'Description withheld: untrusted content was removed.'
    : description.slice(0, 240);
  return { text, flagged };
}

export interface ChordLyricSegment {
  chord?: string;
  lyric: string;
}

export interface ChordProParsedLine {
  segments: ChordLyricSegment[];
  plainText: string;
  hasChords: boolean;
}

export interface ChordProParsedSection {
  label: string;
  sectionType: 'verse' | 'chorus' | 'bridge' | 'intro';
  lines: ChordProParsedLine[];
}

export interface ChordProValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  chordCount: number;
}

// Standard musical chord symbol regex (e.g. C, Am, F#m7, Bbmaj7, C/G, Dsus4, Em9, Gdim)
const CHORD_TOKEN_REGEX =
  /^[A-G](?:#|b)?(?:maj|min|m|dim|aug|sus|add|M)?[0-9]*(?:\((?:#|b)?[0-9]+\))*(?:\/[A-G](?:#|b)?)?$/;

export function isChordSymbol(inner: string): boolean {
  const trimmed = inner.trim();
  if (!trimmed) return false;
  return CHORD_TOKEN_REGEX.test(trimmed);
}

/**
 * Strip ChordPro inline chords like [Am] or [G/B] and directives like {title:...}
 * so chords can NEVER leak onto audience projector slides.
 */
export function stripChordProTags(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\{[^}\n]*\}/g, '')
    .replace(/\[([^\]\n]+)\]/g, (full, inner: string) => (isChordSymbol(inner) ? '' : full))
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function detectChordProInLyrics(raw: string): boolean {
  if (!raw) return false;
  const regex = /\[([^\]\n]+)\]/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    if (isChordSymbol(match[1])) return true;
  }
  return false;
}

export function parseChordProLine(line: string): ChordProParsedLine {
  const segments: ChordLyricSegment[] = [];
  const regex = /\[([^\]\n]+)\]/g;
  let lastIndex = 0;
  let pendingChord: string | undefined;
  let hasChords = false;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(line)) !== null) {
    const tokenInner = match[1].trim();
    if (!isChordSymbol(tokenInner)) {
      continue;
    }
    const textBefore = line.slice(lastIndex, match.index);
    if (textBefore.length > 0 || pendingChord !== undefined) {
      segments.push({
        ...(pendingChord ? { chord: pendingChord } : {}),
        lyric: textBefore,
      });
      pendingChord = undefined;
    }
    pendingChord = tokenInner;
    hasChords = true;
    lastIndex = match.index + match[0].length;
  }

  const tail = line.slice(lastIndex);
  if (tail.length > 0 || pendingChord !== undefined || segments.length === 0) {
    segments.push({
      ...(pendingChord ? { chord: pendingChord } : {}),
      lyric: tail,
    });
  }

  const plainText = segments.map((s) => s.lyric).join('').replace(/\s{2,}/g, ' ').trim();
  return { segments, plainText, hasChords };
}

function inferSectionType(label: string): 'verse' | 'chorus' | 'bridge' | 'intro' {
  const lower = label.toLowerCase();
  if (/chorus|قرار|refrain/.test(lower)) return 'chorus';
  if (/bridge|جسر/.test(lower)) return 'bridge';
  if (/intro|مقدمة/.test(lower)) return 'intro';
  return 'verse';
}

export function parseChordProSheet(raw: string): ChordProParsedSection[] {
  const normalized = (raw || '').replace(/\r\n/g, '\n');
  const blocks = normalized.split(/\n\s*\n/).filter((b) => b.trim().length > 0);
  if (blocks.length === 0) return [];

  const sections: ChordProParsedSection[] = [];

  blocks.forEach((block, idx) => {
    const rawLines = block.split('\n');
    let label = `Section ${idx + 1}`;
    let sectionType: ChordProParsedSection['sectionType'] = 'verse';
    const contentLines: string[] = [];

    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i].trimEnd();
      const trimmed = line.trim();
      if (!trimmed) continue;

      // ChordPro directives {c: Chorus} / {soc} / {comment: ...}
      if (/^\{([^}]+)\}$/.test(trimmed)) {
        const inner = trimmed.slice(1, -1).trim();
        if (/^(soc|start_of_chorus)$/i.test(inner)) {
          label = 'Chorus';
          sectionType = 'chorus';
          continue;
        }
        if (/^(eoc|end_of_chorus)$/i.test(inner)) {
          continue;
        }
        const colonIdx = inner.indexOf(':');
        if (colonIdx > 0) {
          const directive = inner.slice(0, colonIdx).trim().toLowerCase();
          const val = inner.slice(colonIdx + 1).trim();
          if (['c', 'comment', 'comment_italic', 'section', 'title', 't'].includes(directive) && val) {
            label = val;
            sectionType = inferSectionType(val);
            continue;
          }
        }
        continue;
      }

      // Square-bracket section header on its own line (e.g. [Chorus], [القرار], [Verse 1]) when NOT a chord symbol
      if (i === 0 && /^\[([^\]\n]+)\]$/.test(trimmed)) {
        const inner = trimmed.slice(1, -1).trim();
        if (!isChordSymbol(inner)) {
          label = inner;
          sectionType = inferSectionType(inner);
          continue;
        }
      }

      contentLines.push(line);
    }

    if (contentLines.length > 0) {
      sections.push({
        label,
        sectionType,
        lines: contentLines.map((l) => parseChordProLine(l)),
      });
    }
  });

  return sections;
}

export function validateChordPro(raw: string): ChordProValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const text = (raw || '').replace(/\r\n/g, '\n');

  if (!text.trim()) {
    return {
      valid: false,
      errors: ['Chord sheet content cannot be empty.'],
      warnings: [],
      chordCount: 0,
    };
  }

  let chordCount = 0;
  const lines = text.split('\n');
  lines.forEach((line, idx) => {
    const lineNum = idx + 1;
    let depth = 0;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '[') {
        if (depth > 0) {
          errors.push(`Line ${lineNum}: Nested "[" bracket detected.`);
        }
        depth++;
      } else if (ch === ']') {
        if (depth === 0) {
          errors.push(`Line ${lineNum}: Unmatched closing "]" bracket.`);
        } else {
          depth--;
        }
      }
    }
    if (depth > 0) {
      errors.push(`Line ${lineNum}: Unclosed "[" chord bracket.`);
    }

    const emptyMatch = /\[\s*\]/.test(line);
    if (emptyMatch) {
      errors.push(`Line ${lineNum}: Empty chord bracket "[]" is not allowed.`);
    }

    const tokenRegex = /\[([^\]\n]+)\]/g;
    let m: RegExpExecArray | null;
    while ((m = tokenRegex.exec(line)) !== null) {
      const inner = m[1].trim();
      if (isChordSymbol(inner)) {
        chordCount++;
      } else if (line.trim() !== m[0]) {
        warnings.push(`Line ${lineNum}: "[${inner}]" is not recognized as a standard chord symbol.`);
      }
    }
  });

  if (chordCount === 0) {
    warnings.push('No inline [Chord] markers detected yet (e.g. [Am], [G], [F]).');
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    chordCount,
  };
}

/**
 * Extracts the next N words cleanly for stage cue previews (supports Arabic & English).
 */
export function extractNextWordsPreview(slideText: string, wordCount = 3): string {
  const clean = stripChordProTags(slideText || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  const words = clean.split(' ').filter(Boolean);
  if (words.length <= wordCount) return words.join(' ');
  return `${words.slice(0, wordCount).join(' ')}…`;
}

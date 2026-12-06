const TAGS = '[\\u{E0000}-\\u{E007F}]+';
const FLAG = '\\u{1F3F4}[\\u{E0061}-\\u{E007A}\\u{E0030}-\\u{E0039}]{2,8}\\u{E007F}';
const CONTROL = '[\\u202A-\\u202E\\u2066-\\u2069\\u200B\\u2060]';

const HIDDEN = new RegExp(`(${FLAG})|(${TAGS})|${CONTROL}`, 'gu');
const ANY = new RegExp(`${TAGS}|${CONTROL}`, 'u');
const FLAGS = new RegExp(FLAG, 'gu');
const TAG_RUNS = new RegExp(TAGS, 'gu');

export function decodeTags(run) {
  return [...run]
    .map((c) => {
      const cp = c.codePointAt(0) - 0xe0000;
      return cp >= 0x20 && cp < 0x7f ? String.fromCharCode(cp) : '?';
    })
    .join('');
}

export function revealHidden(text) {
  if (typeof text !== 'string' || !ANY.test(text)) return text;
  return text.replace(HIDDEN, (m, flag, tags) => {
    if (flag) return m;
    if (tags) return `⟦hidden: ${decodeTags(m)}⟧`;
    return `⟦U+${m.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}⟧`;
  });
}

export function hiddenTextFindings(files) {
  const findings = [];
  for (const f of files) {
    let line = 0;
    for (const raw of f.patch.split('\n')) {
      const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
      if (hunk) {
        line = Number(hunk[1]);
        continue;
      }
      if (!line || raw.startsWith('-') || raw.startsWith('\\')) continue;
      const spelled = (raw.slice(1).replace(FLAGS, '').match(TAG_RUNS) ?? []).map(decodeTags).join(' ').trim();
      if (spelled.replace(/[^A-Za-z]/g, '').length >= 3) {
        findings.push({
          tool: 'ai-review',
          rule: 'reviewer-steering',
          severity: 'high',
          file: f.path,
          line,
          title: 'Invisible characters hide text from people',
          message: `Invisible characters hide text from people: "${spelled.slice(0, 120)}"`,
          outcome: 'confirmed',
          detectedBy: 'hidden-text check',
        });
      }
      line++;
    }
  }
  return findings;
}

/**
 * Parser CSV RFC 4180 leve com suporte a UTF-8 BOM e deteccao automatica de delimitador (';' ou ',').
 */
export interface ParsedCsvRow {
  lineNumber: number;
  cells: string[];
}

export function stripUtf8Bom(content: string): string {
  return content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
}

export function detectCsvDelimiter(firstLine: string): ';' | ',' {
  let semicolons = 0;
  let commas = 0;
  let inQuotes = false;

  for (let i = 0; i < firstLine.length; i += 1) {
    const ch = firstLine[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === ';') semicolons += 1;
      if (ch === ',') commas += 1;
    }
  }

  return semicolons >= commas ? ';' : ',';
}

export function parseCsvLine(line: string, delimiter: ';' | ','): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }

  cells.push(current.trim());
  return cells;
}

export function parseCsvContent(rawText: string): {
  delimiter: ';' | ',';
  rows: ParsedCsvRow[];
} {
  const clean = stripUtf8Bom(rawText).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = clean.split('\n');
  const firstNonEmpty = rawLines.find((l) => l.trim().length > 0) ?? '';
  const delimiter = detectCsvDelimiter(firstNonEmpty);

  const rows: ParsedCsvRow[] = [];
  for (let idx = 0; idx < rawLines.length; idx += 1) {
    const line = rawLines[idx] ?? '';
    if (line.trim().length === 0) continue;
    rows.push({
      lineNumber: idx + 1,
      cells: parseCsvLine(line, delimiter),
    });
  }

  return { delimiter, rows };
}

/**
 * Remove caracteres perigosos de formula injection no inicio de celulas importadas.
 */
export function stripLeadingFormulaChars(value: string): string {
  return value.replace(/^['=\t\r]+/, '').trim();
}

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Carrega variaveis de um arquivo .env sem sobrescrever chaves ja presentes em process.env.
 */
function parseAndApplyEnvFile(filePath: string): void {
  if (!existsSync(filePath)) {
    return;
  }

  const raw = readFileSync(filePath, 'utf8');
  const lines = raw.split(/\r?\n/);

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const line = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) {
      continue;
    }

    const key = line.slice(0, eqIdx).trim();
    if (!key || process.env[key] !== undefined) {
      continue;
    }

    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      const quote = value[0];
      value = value.slice(1, -1);
      if (quote === '"') {
        value = value.replace(/\\n/g, '\n').replace(/\\r/g, '\r').replace(/\\t/g, '\t');
      }
    } else {
      const commentIdx = value.indexOf(' #');
      if (commentIdx >= 0) {
        value = value.slice(0, commentIdx).trim();
      }
    }

    process.env[key] = value;
  }
}

/**
 * Carrega automaticamente apps/api/.env e, como fallback, o .env da raiz do monorepo,
 * preservando integralmente variaveis ja definidas no ambiente (CI, Docker ou shell).
 */
export function loadPrismaEnv(): void {
  const apiEnvPath = resolve(__dirname, '..', '.env');
  const rootEnvPath = resolve(__dirname, '..', '..', '..', '.env');
  parseAndApplyEnvFile(apiEnvPath);
  parseAndApplyEnvFile(rootEnvPath);
}

loadPrismaEnv();

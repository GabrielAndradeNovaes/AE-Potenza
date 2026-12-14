import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';

// OWASP baseline para Argon2id (19 MiB, 2 iteracoes, paralelismo 1)
export const ARGON2_OPTIONS: argon2.Options = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

@Injectable()
export class PasswordService {
  private dummyHashPromise: Promise<string> | null = null;

  async hash(plainPassword: string): Promise<string> {
    return argon2.hash(plainPassword, ARGON2_OPTIONS);
  }

  async verify(hash: string, plainPassword: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, plainPassword);
    } catch {
      return false;
    }
  }

  /**
   * Executa verificacao constante quando o usuario nao e encontrado,
   * dificultando enumeracao de contas por tempo de resposta.
   */
  async verifyDummy(plainPassword: string): Promise<void> {
    if (!this.dummyHashPromise) {
      this.dummyHashPromise = this.hash('PotenzaDummyTimingShield#2026');
    }
    const dummyHash = await this.dummyHashPromise;
    await this.verify(dummyHash, plainPassword);
  }
}

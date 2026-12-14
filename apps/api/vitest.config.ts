import ts from 'typescript';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * Plugin leve baseado no proprio TypeScript para emitir `design:paramtypes`
 * (emitDecoratorMetadata) exigido pelo DI do NestJS nos testes Vitest, sem
 * depender de binarios nativos externos.
 */
function nestTsMetadataPlugin(): Plugin {
  return {
    name: 'nest-ts-metadata',
    enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('.ts') || id.endsWith('.d.ts') || id.includes('node_modules')) {
        return null;
      }
      const output = ts.transpileModule(code, {
        fileName: id,
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.ESNext,
          experimentalDecorators: true,
          emitDecoratorMetadata: true,
          sourceMap: true,
          inlineSources: true,
        },
      });
      return {
        code: output.outputText,
        map: output.sourceMapText ? JSON.parse(output.sourceMapText) : null,
      };
    },
  };
}

export default defineConfig({
  test: {
    globals: false,
    environment: 'node',
    include: ['src/**/*.spec.ts'],
  },
  plugins: [nestTsMetadataPlugin()],
});

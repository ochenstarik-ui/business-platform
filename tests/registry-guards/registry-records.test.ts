import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import {
  CONSOLIDATED_REGISTRY,
  CONSOLIDATED_REGISTRY_MINIMUM,
  checkRepeats,
  loadConsolidatedRegistry,
  makeConsolidatedItem,
  type ConsolidatedRegistryModule,
} from '../repeat-guard.js';
import { getRepoFiles, type RepoSourceFile } from '../repo-walk.js';

function mockFile(relativePath: string, content: string): RepoSourceFile {
  return {
    fullPath: resolve(relativePath),
    relativePath,
    repoRelativePath: `/${relativePath}`,
    content,
    extension: '.ts',
  };
}

const duplicateCases = CONSOLIDATED_REGISTRY;

describe('FND-TEST-2: независимые записи реестра', () => {
  // Точное число записей здесь не записывается: иначе эту строку правила бы каждая новая
  // запись, и файл снова стал бы общим для всех полос. Потерю файла ловит нижняя граница.
  it('записей не меньше нижней границы, имена не повторяются', () => {
    expect(CONSOLIDATED_REGISTRY.length).toBeGreaterThanOrEqual(CONSOLIDATED_REGISTRY_MINIMUM);
    expect(new Set(CONSOLIDATED_REGISTRY.map(({ symbol }) => symbol)).size).toBe(
      CONSOLIDATED_REGISTRY.length,
    );
  });

  it.each(duplicateCases)(
    '$symbol ($taskId): вторая копия роняет сторожа и называет обе точки',
    (item) => {
      const duplicatePath = item.scope
        ? `${item.scope}/duplicate-${item.symbol}.ts`
        : `tests/duplicates/duplicate-${item.symbol}.ts`;
      const result = checkRepeats({
        registry: [item],
        files: [
          mockFile(item.canonicalFile, `export function ${item.symbol}() {}`),
          mockFile(duplicatePath, `export function ${item.symbol}() {}`),
        ],
      });

      expect(result.ok).toBe(false);
      expect(result.violations).toHaveLength(1);
      expect(result.violations[0]?.message).toContain(item.canonicalFile);
      expect(result.violations[0]?.message).toContain(`${duplicatePath}:1`);
    },
  );

  it('удаление файла записи нарушает нижнюю границу обхода', () => {
    // Берётся ровно столько записей, сколько требует нижняя граница: проверка не должна
    // зависеть от того, сколько записей добавили полосы после последнего подъёма границы.
    const modules = Object.fromEntries(
      CONSOLIDATED_REGISTRY.slice(0, CONSOLIDATED_REGISTRY_MINIMUM).map((item, index) => [
        `./registry/entry-${index}.ts`,
        { default: item } satisfies ConsolidatedRegistryModule,
      ]),
    );
    delete modules['./registry/entry-0.ts'];

    expect(() => loadConsolidatedRegistry(modules)).toThrow(
      `ожидалось не менее ${CONSOLIDATED_REGISTRY_MINIMUM} файлов записей`,
    );
  });

  it('подмена домена вещи в записи обнаруживается боевым сторожем', () => {
    const original = CONSOLIDATED_REGISTRY.find(({ symbol }) => symbol === 'compareAsc');
    expect(original).toBeDefined();
    if (!original) return;
    expect(original.canonicalFile).toBe('apps/api/src/compare-asc.ts');

    const changed = makeConsolidatedItem(
      original.symbol,
      'apps/api/src/wrong-domain.ts',
      original.description,
      original.patterns,
      original.scope,
      original.taskId,
    );
    const result = checkRepeats({ registry: [changed], files: getRepoFiles() });

    expect(result.ok).toBe(false);
    expect(result.problems.join('\n')).toContain('дом изменился');
    expect(result.problems.join('\n')).toContain('apps/api/src/wrong-domain.ts');
    expect(result.problems.join('\n')).toContain('apps/api/src/compare-asc.ts');
  });
});

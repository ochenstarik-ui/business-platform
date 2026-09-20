import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * «Меня запустили как программу» против «меня ввезли как пакет».
 *
 * Сравнивает адрес модуля с адресом файла, который передали интерпретатору
 * первым доводом. Никакого знания об окружении, только два адреса.
 * Относительный путь и обратные косые черты Windows приводятся к тому же
 * виду `file://`, что и `import.meta.url`.
 */
export function isEntryModule(moduleUrl: string, argv: readonly string[]): boolean {
  if (typeof moduleUrl !== 'string' || moduleUrl.length === 0) {
    return false;
  }
  if (!Array.isArray(argv) || argv.length < 2) {
    return false;
  }
  const scriptPath = argv[1];
  if (typeof scriptPath !== 'string' || scriptPath.length === 0) {
    return false;
  }
  try {
    return moduleUrl === pathToFileURL(resolve(scriptPath)).href;
  } catch {
    return false;
  }
}

/**
 * «Меня запустили как программу» против «меня ввезли как пакет».
 *
 * Сравнивает адрес модуля с адресом файла, который передали интерпретатору
 * первым доводом. Никакого знания об окружении, только два адреса.
 * Относительный путь и обратные косые черты Windows приводятся к тому же
 * виду `file://`, что и `import.meta.url`.
 */
export function isEntryModule(moduleUrl: string, argv: readonly string[]): boolean {
  void moduleUrl;
  void argv;
  throw new Error('не реализовано');
}

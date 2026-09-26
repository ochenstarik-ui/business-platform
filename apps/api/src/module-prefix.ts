/**
 * Нормализация префикса маршрутов модуля API.
 *
 * Договор:
 * - не-строка (null, undefined, число и т.п.) -> ''
 * - пустая строка '' или строка из одних пробелов -> '' (пустой префикс = отсутствие префикса)
 * - начальный слэш добавляется, если отсутствует ('staff' -> '/staff')
 * - завершающие слэши срезаются ('/staff/' -> '/staff', '/staff///' -> '/staff')
 * - одиночный слэш '/' или строка только из слэшей '///' -> '/' (корень)
 */
export function cleanPrefix(raw: unknown): string {
  if (typeof raw !== 'string') {
    return '';
  }
  const trimmed = raw.trim();
  if (trimmed === '') {
    return '';
  }
  let p = trimmed.startsWith('/') ? trimmed : '/' + trimmed;
  p = p.replace(/\/+$/, '');
  return p === '' ? '/' : p;
}

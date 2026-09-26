/**
 * Общий набор служебных имён спецификации, используемых построителями запросов (@krona/db).
 *
 * Служебные поля управляют параметрами формирования SQL-запроса (таблица, проекция столбцов,
 * фильтры WHERE, сортировка, пагинация, ON CONFLICT, RETURNING и др.) и не должны
 * попадать в запрос как данные столбцов.
 */
export const COMMON_SPEC_CONTROL_FIELDS: Set<string> = new Set<string>([
  'table',
  'columns',
  'allowedColumns',
  'systemColumns',
  'customFieldKeys',
  'whereEquals',
  'returning',
  'limit',
  'offset',
  'setColumns',
  'orderBy',
  'conflictColumns',
  'updateColumns',
]);

/**
 * Platform Block Contract — типизированный контракт подключения блока.
 *
 * Кодовое отражение docs/109-PLATFORM-BLOCK-CONTRACT.md: любой блок
 * (Коммуникация, Help Desk, Табель, CRM) объявляет себя через BlockManifest,
 * настройки — через SettingsSchema, поля — через общий реестр типов,
 * а перевод объектов между блоками — через PromoteTarget/PromoteRequest.
 *
 * Только контракт: без рантайма, кроме реестра имён типов полей.
 */

/**
 * Единый реестр типов полей (docs/52-FIELD-TYPES-REFERENCE). И системные, и
 * пользовательские поля во всех блоках описываются этими типами — одинаково.
 */
export const KRONA_FIELD_TYPES = [
  'text',
  'integer',
  'boolean',
  'date',
  'datetime',
  'money',
  'select',
  'multiselect',
  'relation',
  'email',
  'phone',
  'url',
  'json',
] as const;

export type FieldType = (typeof KRONA_FIELD_TYPES)[number];

/**
 * Валидация подмножества типов полей относительно полного перечня KRONA_FIELD_TYPES.
 */
export function validateFieldTypeSubset(subset: readonly string[]): boolean {
  if (!Array.isArray(subset) || subset.length === 0) {
    return false;
  }
  const fullSet = new Set<string>(KRONA_FIELD_TYPES);
  const seen = new Set<string>();
  for (const item of subset) {
    if (typeof item !== 'string' || !fullSet.has(item) || seen.has(item)) {
      return false;
    }
    seen.add(item);
  }
  return true;
}

/**
 * Режим системного поля (docs/51-CONFIGURATION-ENGINE §2). Определяет, что
 * администратор может сделать с полем через Configuration Engine.
 */
export type SystemFieldMode = 'REQUIRED_SYSTEM' | 'OPTIONAL_SYSTEM' | 'CONFIGURABLE_SYSTEM';

/** Описание одного поля настроек или схемы. */
export interface FieldDef {
  key: string;
  type: FieldType;
  label: string;
  required?: boolean;
  description?: string;
  /** Варианты для select/multiselect. */
  options?: ReadonlyArray<{ value: string; label: string }>;
  /** Для relation: id целевой сущности (например "contacts.Contact"). */
  relationTarget?: string;
}

/** Группа (секция) настроек блока. */
export interface SettingGroupDef {
  key: string;
  label: string;
  fields: FieldDef[];
}

/**
 * Декларативная схема настроек блока. Ядро строит из неё раздел
 * «Настройки → [Блок]» — одинаково для всех блоков (docs/109 §4).
 */
export interface SettingsSchema {
  groups: SettingGroupDef[];
}

/** Слот UI-расширения (docs/34-MODULE-SYSTEM). */
export interface UiExtension {
  slot: string;
  component: string;
}

/**
 * Цель кросс-блочного перевода (docs/109 §6). Например: из сообщения
 * создать сделку CRM или заявку Help Desk.
 */
export interface PromoteTarget {
  /** Целевой объект в нотации "<block>.<Entity>", например "crm.Deal". */
  target: string;
  /** Подпись действия для UI, например "Перевести в сделку". */
  label: string;
  /** Публичная доменная команда блока-получателя, например "crm.createDeal". */
  command: string;
}

/**
 * Манифест блока — обязательные для контракта поля (docs/109 §3).
 * Полный формат манифеста модуля — docs/54-MODULE-LIFECYCLE.
 */
export interface BlockManifest {
  /** Идентификатор в нотации "ru.krona.<block>". */
  id: string;
  name: string;
  version?: string;
  /** Hard-зависимости: блок не работает без них. */
  dependencies: string[];
  /** Soft-зависимости: включают дополнительные возможности, если активны. */
  optionalDependencies?: string[];
  permissions: string[];
  entities: string[];
  /** Сущности, поддерживающие Configuration Engine / Field Builder. */
  configurableEntities?: string[];
  eventsEmitted?: string[];
  eventsConsumed?: string[];
  /** Схема настроек (инлайн) или путь к файлу схемы. */
  settingsSchema?: SettingsSchema | string;
  /** Доступные цели перевода объектов в другие блоки. */
  promoteTargets?: PromoteTarget[];
  uiExtensions?: UiExtension[];
  apiPrefix?: string;
  routes?: string[];
}

/** Запрос на перевод объекта одного блока в объект другого (docs/109 §6). */
export interface PromoteRequest {
  /** Источник в нотации "<block>.<Entity>", например "communication.Message". */
  sourceType: string;
  sourceId: string;
  /** Целевой объект, должен присутствовать в promoteTargets источника. */
  target: string;
  /** Предзаполнение полей целевого объекта. */
  payload?: Record<string, unknown>;
  /**
   * Ключ идемпотентности: повторный перевод того же источника с тем же ключом
   * не создаёт дубль (docs/109 §6).
   */
  idempotencyKey?: string;
}

/** Результат перевода: созданный объект и двусторонняя origin-связь. */
export interface PromoteResult {
  target: string;
  targetId: string;
  /** Ссылка на источник, сохранённая в целевом объекте. */
  origin: { sourceType: string; sourceId: string };
}

/**
 * Сервис кросс-блочного перевода. Реализуется ядром: находит блок-получатель
 * по target, вызывает его публичную команду под его permissions и фиксирует
 * origin-связь. Прямой записи в чужие таблицы не происходит (docs/34 изоляция).
 */
export interface BlockPromoteService {
  /** Цели, реально доступные с учётом включённых блоков (optional deps). */
  availableTargets(sourceType: string): Promise<PromoteTarget[]>;
  promote(request: PromoteRequest): Promise<PromoteResult>;
}

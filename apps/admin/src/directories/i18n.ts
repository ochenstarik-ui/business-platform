import { i18n } from '@krona/config/i18n';

export const directoriesRu = {
  title: 'Справочники',
  description:
    'Справочник — это вид сущности и его поля: товары, компоненты, клиенты, единицы измерения, статусы и прочее.',
  loading: 'Загрузка...',
  retry: 'Повторить',
  errorTitle: 'Ошибка загрузки',
  directoriesUnavailable: 'Служба видов сущностей сейчас недоступна. Попробуйте позже.',
  list: {
    columns: {
      name: 'Название',
      slug: 'Опознаватель',
      fieldsCount: 'Полей',
      createdAt: 'Заведён',
      actions: 'Действия',
    },
    fieldsLink: 'поля',
    recordsLink: 'записи',
    open: 'Открыть справочник',
    countUnknown: '—',
    empty: 'Справочников пока нет',
    emptyDescription: 'Заведите первый справочник формой ниже',
  },
  page: {
    back: 'К справочникам',
    sections: {
      fields: 'Поля',
      records: 'Записи',
    },
    notFound: 'Такого справочника нет',
    notFoundDescription: 'Проверьте опознаватель в адресе или вернитесь к списку',
  },
  add: {
    title: 'Завести справочник',
    nameLabel: 'Название',
    namePlaceholder: 'Единицы измерения',
    slugLabel: 'Опознаватель',
    slugPlaceholder: 'units',
    slugHint: 'Строчные латинские буквы, цифры и подчёркивание; начинается с буквы; до 63 знаков',
    submit: 'Завести',
    success: 'Справочник заведён',
    error: 'Не удалось завести справочник',
    invalidSlug:
      'Опознаватель не подходит: нужны строчные латинские буквы, цифры и подчёркивание, первая — буква, не длиннее 63 знаков',
    invalid: 'Название или опознаватель не того вида',
    slugTaken: 'Такой опознаватель уже занят',
  },
};

export const directoriesEn = {
  title: 'Directories',
  description:
    'A directory is an entity type with its fields: goods, components, customers, units, statuses and so on.',
  loading: 'Loading...',
  retry: 'Retry',
  errorTitle: 'Loading error',
  directoriesUnavailable: 'The entity types service is unavailable right now. Try again later.',
  list: {
    columns: {
      name: 'Name',
      slug: 'Identifier',
      fieldsCount: 'Fields',
      createdAt: 'Created',
      actions: 'Actions',
    },
    fieldsLink: 'fields',
    recordsLink: 'records',
    open: 'Open the directory',
    countUnknown: '—',
    empty: 'No directories yet',
    emptyDescription: 'Create the first directory with the form below',
  },
  page: {
    back: 'Back to directories',
    sections: {
      fields: 'Fields',
      records: 'Records',
    },
    notFound: 'There is no such directory',
    notFoundDescription: 'Check the identifier in the address or go back to the list',
  },
  add: {
    title: 'Create a directory',
    nameLabel: 'Name',
    namePlaceholder: 'Units of measure',
    slugLabel: 'Identifier',
    slugPlaceholder: 'units',
    slugHint: 'Lowercase latin letters, digits and underscore; starts with a letter; up to 63 characters',
    submit: 'Create',
    success: 'Directory created',
    error: 'Could not create the directory',
    invalidSlug:
      'The identifier does not fit: lowercase latin letters, digits and underscore, the first one a letter, at most 63 characters',
    invalid: 'The name or the identifier has the wrong shape',
    slugTaken: 'This identifier is already taken',
  },
};

i18n.addResourceBundle('ru', 'directories', directoriesRu, true, true);
i18n.addResourceBundle('en', 'directories', directoriesEn, true, true);

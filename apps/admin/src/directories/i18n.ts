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
    slugPreview: 'Будет заведён как:',
    slugHint: 'Опознаватель выводится из названия сам — вводить его не нужно',
    submit: 'Завести',
    success: 'Справочник заведён',
    error: 'Не удалось завести справочник',
    emptyName: 'Введите название справочника',
    unslugifiable: 'Из такого названия опознаватель не выходит: нужна хотя бы одна буква или цифра',
    reasons: {
      slug_taken: 'Такой опознаватель уже занят',
      invalid_slug: 'Апи не приняло опознаватель, выведенный из названия',
      invalid_name: 'Апи не приняло название',
      invalid_body: 'Апи не приняло запрос: название или опознаватель не того вида',
    },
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
    slugPreview: 'Will be created as:',
    slugHint: 'The identifier is derived from the name; there is nothing to type',
    submit: 'Create',
    success: 'Directory created',
    error: 'Could not create the directory',
    emptyName: 'Enter the directory name',
    unslugifiable: 'No identifier comes out of such a name: it needs at least one letter or digit',
    reasons: {
      slug_taken: 'This identifier is already taken',
      invalid_slug: 'The API refused the identifier derived from the name',
      invalid_name: 'The API refused the name',
      invalid_body: 'The API refused the request: the name or the identifier has the wrong shape',
    },
  },
};

i18n.addResourceBundle('ru', 'directories', directoriesRu, true, true);
i18n.addResourceBundle('en', 'directories', directoriesEn, true, true);

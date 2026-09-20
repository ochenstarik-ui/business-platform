import { i18n } from '@krona/config/i18n';

export const errorsRu = {
  errorTitle: 'Ошибка загрузки',
  retry: 'Повторить',
  codeLabel: 'Код:',
  fallbackAction: 'Не удалось выполнить действие из-за непредвиденного ответа сервера. Попробуйте повторить запрос или обратитесь в поддержку.',
  fallbackLoad: 'Не удалось загрузить данные из-за непредвиденного ответа сервера. Попробуйте обновить страницу или обратитесь в поддержку.',
  supportHint: 'Если ошибка повторяется, обратитесь в техническую поддержку.',
  skipped: {
    one: 'Показано {{shown}} из {{total}}, одна запись повреждена',
    few: 'Показано {{shown}} из {{total}}, {{skipped}} записи повреждены',
    many: 'Показано {{shown}} из {{total}}, {{skipped}} записей повреждено',
  },
  reasons: {
    // Отказ в праве
    forbidden: 'Недостаточно прав для выполнения этого действия. Обратитесь к администратору.',
    unauthorized: 'Сессия завершена или не авторизована. Пожалуйста, войдите снова.',
    access_denied: 'Доступ ограничен. У вашей учётной записи нет необходимых прав.',
    permission_denied: 'Недостаточно прав для выполнения этого действия.',
    unknown_permission: 'Право «{{permission}}» не входит в набор прав платформы.',
    owner_protected: 'Должность владельца защищена: её нельзя переименовать, лишить прав или удалить.',
    cannot_remove_self: 'Нельзя удалить собственную учётную запись.',

    // Не найдено
    not_found: 'Запрашиваемая запись не найдена. Возможно, она была удалена.',
    missing_anchor: 'Курсор пагинации указывает на несуществующую запись. Обновите список.',
    role_not_found: 'Указанная должность не найдена.',
    member_not_found: 'Сотрудник не найден.',

    // Занято
    in_use: 'Должность занята: сотрудников — {{members_count}}, приглашений — {{invites_count}}.',
    conflict: 'Запись была изменена другим пользователем или конфликтует с существующими данными.',

    // Повтор имени / идентификатора
    name_taken: 'Запись с названием «{{name}}» уже существует.',
    slug_taken: 'Опознаватель «{{slug}}» уже занят. Выберите другое название.',
    already_exists: 'Запись с такими данными уже существует.',
    key_taken: 'Поле с ключом «{{key}}» уже существует.',
    email_taken: 'Сотрудник с такой почтой уже приглашён или состоит в организации.',

    // Недопустимое значение
    validation_error: 'Введённые данные не прошли проверку. Проверьте правильность заполнения полей.',
    invalid_value: 'Указано недопустимое значение в данных.',
    required: 'Обязательное поле не заполнено.',
    invalid_format: 'Неверный формат данных.',
    invalid_body: 'Некорректное тело запроса.',
    invalid_object: 'Ожидался объект с данными.',
    invalid_email: 'Укажите корректный адрес электронной почты.',
    invalid_field_type: 'Указан недопустимый тип поля.',
    invalid_manifest: 'Манифест модуля содержит ошибки.',
    out_of_range: 'Значение выходит за допустимый диапазон.',
    too_long: 'Название слишком длинное (превышен лимит знаков).',
    nothing_to_update: 'Нечего сохранять: данные не изменились.',
    field_not_allowed: 'Поле «{{field}}» не разрешено для изменения.',
    unslugifiable: 'Название должно содержать буквы или цифры для создания опознавателя.',
    empty_name: 'Укажите название.',
    invalid_current_password: 'Текущий пароль указан неверно.',
    schema_invalid: 'Схема настроек модуля повреждена или содержит ошибки.',
    no_settings: 'Настройки для данного модуля отсутствуют.',
    profile_update_failed: 'Не удалось обновить данные профиля. Проверьте введённые данные.',
    password_change_failed: 'Не удалось изменить пароль. Проверьте правильность заполнения.',
    session_revoke_failed: 'Не удалось завершить сессию. Попробуйте позже.',
    save_failed: 'Не удалось сохранить изменения.',
    delete_failed: 'Не удалось удалить запись.',
    contacts_linked: 'Нельзя удалить компанию, к которой привязаны контакты.',

    // Слишком большой запрос
    payload_too_large: 'Размер запроса превышает допустимый предел. Уменьшите объём передаваемых данных.',
    too_large: 'Размер переданных данных слишком велик.',
    request_too_large: 'Запрос превышает допустимый объём данных.',
    HTTP_413: 'Размер запроса превышает допустимый лимит сервера.',

    // Нет связи
    unavailable: 'Служба временно недоступна. Попробуйте позже.',
    network_error: 'Не удалось связаться с сервером. Проверьте подключение к сети.',
    connection_failed: 'Связь с сервером прервалась. Попробуйте повторить запрос.',
    roles_unavailable: 'Служба должностей сейчас недоступна. Попробуйте позже.',
    directories_unavailable: 'Служба справочников сейчас недоступна. Попробуйте позже.',
    entity_types_unavailable: 'Служба справочников сейчас недоступна. Попробуйте позже.',
    members_unavailable: 'Служба сотрудников сейчас недоступна. Попробуйте позже.',
    modules_unavailable: 'Служба модулей сейчас недоступна. Попробуйте позже.',
    service_unavailable: 'Служба временно недоступна. Попробуйте позже.',

    // HTTP статус-коды
    HTTP_400: 'Сервер не смог обработать запрос. Проверьте правильность введённых данных.',
    HTTP_401: 'Сессия истекла. Пожалуйста, войдите в систему снова.',
    HTTP_403: 'Недостаточно прав для выполнения этого действия.',
    HTTP_404: 'Запрашиваемый ресурс не найден.',
    HTTP_409: 'Конфликт данных: запись уже была изменена или занята.',
    HTTP_422: 'Введённые данные не прошли проверку сервера.',
    HTTP_500: 'Внутренняя ошибка сервера. Попробуйте позже или обратитесь в поддержку.',
    HTTP_502: 'Сервер временно недоступен. Попробуйте позже.',
    HTTP_503: 'Служба временно недоступна. Попробуйте позже.',
    HTTP_504: 'Истекло время ожидания ответа сервера. Попробуйте повторить запрос.',
  },
};

export const errorsEn = {
  errorTitle: 'Loading error',
  retry: 'Retry',
  codeLabel: 'Code:',
  fallbackAction: 'Could not complete the action due to an unexpected server response. Try repeating the request or contact support.',
  fallbackLoad: 'Could not load data due to an unexpected server response. Try refreshing the page or contact support.',
  supportHint: 'If the problem persists, please contact technical support.',
  skipped: {
    one: 'Showing {{shown}} of {{total}}, 1 record is damaged',
    few: 'Showing {{shown}} of {{total}}, {{skipped}} records are damaged',
    many: 'Showing {{shown}} of {{total}}, {{skipped}} records are damaged',
  },
  reasons: {
    // Permissions
    forbidden: 'Not enough permissions to perform this action. Contact your administrator.',
    unauthorized: 'Session expired or unauthorized. Please log in again.',
    access_denied: 'Access denied. Your account lacks the required permissions.',
    permission_denied: 'Not enough permissions to perform this action.',
    unknown_permission: 'The permission "{{permission}}" is not in the platform permission set.',
    owner_protected: 'The owner role is protected: it cannot be renamed, stripped of rights or deleted.',
    cannot_remove_self: 'You cannot remove your own account.',

    // Not found
    not_found: 'The requested record was not found. It might have been deleted.',
    missing_anchor: 'Pagination cursor points to a nonexistent record. Please refresh the list.',
    role_not_found: 'The specified role was not found.',
    member_not_found: 'The member was not found.',

    // In use / conflict
    in_use: 'The role is in use: members — {{members_count}}, invites — {{invites_count}}.',
    conflict: 'The record was changed by another user or conflicts with existing data.',

    // Duplicate name / identifier
    name_taken: 'A record named "{{name}}" already exists.',
    slug_taken: 'Identifier "{{slug}}" is already taken. Please choose another name.',
    already_exists: 'A record with this data already exists.',
    key_taken: 'A field with key "{{key}}" already exists.',
    email_taken: 'A member with this email has already been invited or joined.',

    // Validation / invalid value
    validation_error: 'The submitted data failed validation. Please check the form fields.',
    invalid_value: 'Invalid value specified in data.',
    required: 'Required field is empty.',
    invalid_format: 'Invalid data format.',
    invalid_body: 'Invalid request body.',
    invalid_object: 'An object was expected.',
    invalid_email: 'Enter a valid email address.',
    invalid_field_type: 'Invalid field type specified.',
    invalid_manifest: 'Module manifest contains errors.',
    out_of_range: 'Value is out of acceptable range.',
    too_long: 'The name is longer than the allowed character limit.',
    nothing_to_update: 'Nothing to save: data has not changed.',
    field_not_allowed: 'Field "{{field}}" is not allowed to be modified.',
    unslugifiable: 'Name must contain letters or digits to create an identifier.',
    empty_name: 'Enter a name.',
    invalid_current_password: 'The current password is incorrect.',
    schema_invalid: 'Module settings schema is damaged or contains errors.',
    no_settings: 'Settings for this module are absent.',
    profile_update_failed: 'Failed to update profile details. Please check the entered data.',
    password_change_failed: 'Failed to change password. Please verify the form fields.',
    session_revoke_failed: 'Failed to revoke session. Try again later.',
    save_failed: 'Failed to save changes.',
    delete_failed: 'Failed to delete record.',
    contacts_linked: 'Cannot delete company with linked contacts.',

    // Payload too large
    payload_too_large: 'Request payload exceeds the allowed limit. Please reduce the data size.',
    too_large: 'The data size is too large to process.',
    request_too_large: 'Request exceeds the allowed data size.',
    HTTP_413: 'Request payload exceeds the server limit.',

    // Unavailable / connection error
    unavailable: 'The service is temporarily unavailable. Try again later.',
    network_error: 'Failed to connect to the server. Check your network connection.',
    connection_failed: 'Connection to the server failed. Try repeating the request.',
    roles_unavailable: 'The roles service is unavailable right now. Try again later.',
    directories_unavailable: 'The directories service is unavailable right now. Try again later.',
    entity_types_unavailable: 'The entity types service is unavailable right now. Try again later.',
    members_unavailable: 'The members service is unavailable right now. Try again later.',
    modules_unavailable: 'The modules service is unavailable right now. Try again later.',
    service_unavailable: 'The service is temporarily unavailable. Try again later.',

    // HTTP status codes
    HTTP_400: 'The server could not process the request. Check your input.',
    HTTP_401: 'Session expired. Please log in again.',
    HTTP_403: 'Not enough permissions to perform this action.',
    HTTP_404: 'Requested resource not found.',
    HTTP_409: 'Data conflict: the record was modified or is in use.',
    HTTP_422: 'The entered data failed server validation.',
    HTTP_500: 'Internal server error. Try again later or contact support.',
    HTTP_502: 'Server temporarily unavailable. Try again later.',
    HTTP_503: 'Service temporarily unavailable. Try again later.',
    HTTP_504: 'Server response timed out. Try repeating the request.',
  },
};

i18n.addResourceBundle('ru', 'errors', errorsRu, true, true);
i18n.addResourceBundle('en', 'errors', errorsEn, true, true);

if (i18n.language !== 'ru') {
  void i18n.changeLanguage('ru');
}


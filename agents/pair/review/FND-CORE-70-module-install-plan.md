# FND-CORE-70 — сводный план установки модуля

Полоса: pair-1. Пакет: `packages/core`. Ветка: `pair/module-install-plan`.

## Зачем

У вас уже есть два расчёта: что произойдёт с **сущностями** модуля и что произойдёт с их
**полями**. Служба установки не должна звать их вразнобой и сама склеивать ответы — иначе у
каждого зовущего получится свой порядок и своё мнение о том, можно ли ставить. Нужен один вход:
дал объявленное модулем и то, что уже заведено, — получил единый ответ.

## Что сделать

Новый файл `packages/core/src/module-install-summary.ts` и вывоз из `packages/core/src/index.ts`.

Одно общедоступное средство:

```
buildModuleInstallSummary(input): Result<ModuleInstallSummary, ValidationError>
```

Довод — один объект:

- `moduleId: string`;
- `declaredEntities: readonly string[]` — как в плане сущностей;
- `existingEntities: readonly ExistingEntityType[]` — как в плане сущностей;
- `declaredFields: readonly DeclaredEntityFields[]` — на каждую сущность свой набор;
  запись: `{ entityType: string; fields: readonly DeclaredField[] }`;
- `existingFields: readonly DeclaredEntityFields[]` — то же для уже заведённого.

Ответ `ModuleInstallSummary`:

- `moduleId: string`;
- `entities: ModuleEntityPlan` — ровно то, что возвращает `buildModuleEntityPlan`;
- `fields: readonly ModuleFieldPlan[]` — по одному на сущность, по возрастанию `entityType`;
- `installable: boolean` — истина, только когда истинна у плана сущностей и у каждого плана полей.

Правила:

1. Оба расчёта берутся готовыми: `buildModuleEntityPlan` и `buildModuleFieldPlan`. Своих
   правил не заводить и поведение их не повторять.
2. Отказ любого из них — отказ всего свода, с тем же полем и поводом, что вернул он.
3. Поля для сущности, которой нет среди объявленных, — отказ: `ValidationError` с полем
   `declaredFields`.
4. Сущность объявлена, а набора полей для неё нет — это не ошибка: считается пустым набором.
5. Ответ и вложенные списки заморозить.

## Границы

`packages/core/src/module-install-summary.ts` и одна строка вывоза. Ни `module-entity-plan.ts`,
ни `module-field-plan.ts` не менять.

## Чего не делать

- не заводить второго имени ни одному полю и ни одному средству;
- не пересчитывать внутри то, что уже считают два готовых средства;
- боевой код не знает о проверках.

## Критерий приёмки

1. Каждая из порч обязана ронять прогон:
   - `installable` истинно, когда у полей есть столкновения;
   - `installable` истинно, когда есть столкновения у сущностей;
   - порядок планов полей не по возрастанию;
   - поля для необъявленной сущности принимаются;
   - отсутствие набора полей считается ошибкой.
2. `npx eslint .` чист, весь `packages/core` зелёный, пропущенных нет.
3. В отчёте: число утверждений; по каждой порче — число упавших.

## Про счётчик комплекта

Пересчитывать метаданные последним действием, в чистой рабочей копии.

## Оформление отчёта

Пути в отчёте не оформлять ссылками — не ставить круглые скобки с путём сразу после квадратных
скобок с текстом. Запрет описывать словами, образец не показывать.

---

## Отчёт кодера (agy-codex)

- **Ветка:** pair/module-install-plan
- **Что сделано:**
  1. Опубликована поверхность типов и сигнатур первым коммитом ddb0846 (feat(core): поверхность сводного плана установки модуля (FND-CORE-70)), ветка отправлена в origin pair/module-install-plan как сигнал тестировщику.
  2. В packages/core/src/module-install-summary.ts полностью реализована функция buildModuleInstallSummary(input):
     - Входной довод проверяется на не-null объект (не массив);
     - Для плана сущностей вызывается готовая функция buildModuleEntityPlan({ moduleId: raw.moduleId, declared: raw.declaredEntities, existing: raw.existingEntities }); любой отказ немедленно возвращается с тем же полем и поводом без повторения чужих правил;
     - Доводы declaredFields и existingFields валидируются на наличие и массивы; элементы проверяются на объекты с непустым строковым свойством entityType;
     - Правило 3: если в declaredFields встречается сущность, отсутствующая в declaredEntities, возвращается отказ ValidationError с полем declaredFields (повод undeclared_entity);
     - Правило 4: если объявленная сущность отсутствует в declaredFields или existingFields, это не считается ошибкой — для неё передаётся пустой набор полей [];
     - Для каждой уникальной объявленной сущности (в порядке возрастания entityType) вызывается готовая функция buildModuleFieldPlan({ entityType, declared, existing }); любой отказ немедленно возвращается с тем же полем и поводом;
     - Список fields сформирован строго по одному плану на сущность в порядке возрастания entityType;
     - Флаг installable вычисляется как конъюнкция installable плана сущностей и всех планов полей (истина только тогда, когда истинна у плана сущностей и у каждого плана полей);
     - Ответ ModuleInstallSummary и все вложенные списки глубоко заморожены с помощью deepFreeze.
  3. Экспорты типов DeclaredEntityFields, ModuleInstallSummary, BuildModuleInstallSummaryInput и функции buildModuleInstallSummary добавлены в packages/core/src/index.ts.
  4. Заглушки полностью устранены, рабочий код опубликован коммитом 3f4d42d и отправлен в origin pair/module-install-plan.
  5. Дисциплина ролей PAIRED-TESTING строго соблюдена: работа велась исключительно в packages/core/src/**, файлы тестов не исследовались и не изменялись, файлы module-entity-plan.ts и module-field-plan.ts не модифицировались.
- **Результаты локального прогона проверок:**
  - npx eslint .: чисто (0 ошибок, 0 предупреждений).
  - npm run typecheck: чисто (tsc --build без ошибок).
  - npm run test:boundaries: 4 теста успешно пройдены.
  - npm run build: все 15 пакетов монорепозитория успешно собраны.
  - node scripts/check-docs.mjs: 717 файлов, без замечаний.
  - npm test -- packages/core: все 65 тестовых файлов и 3857 тестов успешно пройдены (0 фейлов).
- **Что спорно:**
  Спорных моментов и расхождений со спецификацией FND-CORE-70 не обнаружено. Все требования и инварианты выполнены.

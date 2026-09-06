# Отчёт: подключение grok к панели пост-мерж аудита

- **Агент:** grok
- **Дата:** 2026-09-06
- **Протокол:** `agents/audit/POST-MERGE-AUDIT.md`

## Что сделано

### Машина и репозиторий

- Чекаут: `/workspace/business-platform` (`git pull` с `origin` Forgejo OK).
- Worktree аналитика: `/home/box/krona/wt-grok-analyst` (ветка `wt-grok-analyst` → `origin/main`).
- Node: **v20.19.2** (в задании указан 22; обёртка в репо требует ≥20 — подходит. Node 22 на этой машине не ставился).

### Почему не системный crontab

На этой машине нет бинаря `crontab` (как в OPS-01). Эквивалент — **Grok Bot routine** `KRONA grok post-merge audit` со расписанием `*/30 * * * *` (каждые 30 минут, круглосуточно: мержи ревьюера могут прийти в любой момент).

### Локальная обёртка (адаптация под grok)

| Переменная | Значение |
|---|---|
| `KRONA_ANALYST_ID` | `grok` |
| `KRONA_REPO_MAIN` | `/workspace/business-platform` |
| `KRONA_WT_BASE` | `/home/box/krona/wt-grok-analyst` |
| `KRONA_AGY` | `/home/box/krona/grok-audit/grok-launcher.sh` |

Скрипты (вне репозитория, на машине grok):

- `/home/box/krona/grok-audit/analyst-tick.sh` — логика tick (fetch, фильтр код-мержа, flock `/tmp/krona-grok-audit.lock`, pending).
- `/home/box/krona/grok-audit/grok-launcher.sh` — **адаптация лаунчера**: в репо ожидается `"$KRONA_AGY" -p "…"` (как у `agy`). Отдельного CLI grok здесь нет — лаунчер только ставит очередь; **модель — сам Grok Bot routine**, который читает `pending.env` и пишет отчёт.

Лог: `~/krona-grok-audit.log`. Stamp после успешного аудита: `~/.krona-grok-audit-sha`.

Отчёты и ветки: `agents/grok/done/audit-<SHA8>.md`, ветка `grok/audit-<SHA8>` (без PR).

### Проверка запуска

Сухой прогон tick обнаружил код-мерж и создал `pending.env` (очередь на первый аудит). Routine каждые 30 мин подхватывает pending и сдаёт отчёт.

## Границы

- Код приложения не менялся этой задачей (только этот отчёт о подключении).
- Чужие отчёты аналитиков до своих выводов не читаются.
- Секреты в отчёт не входят.

## Замечено рядом

В `agents/audit/cron/analyst-tick.sh` на `main` пока захардкожен `agy-analitiks` (GIT_AUTHOR / путь done). Задание обещало `KRONA_ANALYST_ID` — для grok сделана **локальная** обобщённая обёртка, пока репо не обновит upstream-скрипт.

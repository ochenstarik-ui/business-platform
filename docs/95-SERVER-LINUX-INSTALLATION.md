# Установка Business Platform Server на Linux

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Паритет и статус Linux

Business Platform обеспечивает абсолютный паритет возможностей между развертываниями на Windows и Linux. Единая архитектура на TypeScript/Node.js и PostgreSQL обеспечивает нативную работу на современных дистрибутивах (Ubuntu, Debian, RHEL/AlmaLinux). Инструментарий администрирования — **Common Admin Panel** — стирает различия в ОС, предоставляя единый веб-интерфейс для конфигурации, мониторинга и чтения логов.

## 2. Режимы установки (Bare-metal)

Для установки непосредственно на ОС (без контейнеров) предусмотрены автоматизированные bash-скрипты, аналогичные UI-установщику в Windows.

### 2.1. Simple Installation (Простая установка)
Команда `curl -sL https://install.businessplatform.com/linux | bash -s -- --simple`
*   Автоматически устанавливает зависимости (Node.js, PostgreSQL, Redis) через пакетный менеджер ОС (`apt` или `dnf`).
*   Разворачивает All-in-One конфигурацию.
*   Запрашивает домен, генерирует SSL сертификат (через Let's Encrypt / Certbot) и настраивает встроенный веб-сервер.
*   Автоматически создает и запускает `systemd` юниты.

### 2.2. Advanced Installation (Расширенная установка)
Команда `curl -sL https://install.businessplatform.com/linux | bash -s -- --interactive`
*   Позволяет указать внешние DSN для PostgreSQL и Redis.
*   Определяет роли сервера (API, Worker, Cron).
*   Позволяет привязать приложение к нестандартным портам или использовать существующий Nginx/HAProxy в качестве reverse proxy.

## 3. Интеграция с systemd

Основным менеджером процессов в Linux-инсталляциях является `systemd`. Скрипт установки генерирует необходимые `.service` файлы в `/etc/systemd/system/`.

```mermaid
graph TD
    A[systemd]
    
    subgraph "Business Platform Services"
        B[bp-api.service]
        C[bp-worker.service]
    end
    
    A -- Starts/Restarts --> B
    A -- Starts/Restarts --> C
    
    B -- Logs --> D[journald / /var/log/bp/]
    C -- Logs --> D
```

**Пример конфигурации (`bp-api.service`):**
```ini
[Unit]
Description=Business Platform API Service
After=network.target postgresql.service redis.service

[Service]
Environment=NODE_ENV=production
EnvironmentFile=/etc/businessplatform/.env
Type=simple
User=bpadmin
WorkingDirectory=/opt/businessplatform
ExecStart=/usr/bin/node /opt/businessplatform/dist/main.js
Restart=on-failure
RestartSec=10
LimitNOFILE=65536

[Install]
WantedBy=multi-user.target
```

## 4. Контейнеризация (Docker)

Помимо установки на bare-metal, Linux-платформа полностью поддерживает развертывание через Docker и Docker Compose. Это рекомендуемый способ для IT-команд, использующих современные DevOps-практики.

Мы предоставляем официальные Docker-образы для ядра (один образ, разные команды запуска) и готовый `docker-compose.yml` для Simple и Advanced сценариев.

**Особенности Docker-развертывания:**
*   Конфигурация исключительно через переменные окружения (`.env`).
*   Легкое масштабирование через Docker Swarm или Kubernetes.
*   Встроенная поддержка Healthchecks.

## 5. Обновления

Для bare-metal установок обновление инициируется через Common Admin Panel или консольной командой `bp-cli update`, которая скачивает новый релиз, применяет миграции и перезапускает `systemd` юниты.
Для Docker-установок процесс стандартный: `docker pull`, применение миграций специальным job'ом, и пересоздание контейнеров.

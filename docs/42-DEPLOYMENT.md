# Архитектура развертывания (Deployment Architecture)

Этот документ описывает стратегии и архитектуру развертывания платформы Business Platform для различных сред и масштабов бизнеса.

## 1. Режимы развертывания (Deployment Modes)

Архитектура платформы разработана с расчетом на работу в нескольких топологиях:
1. **SaaS (Software-as-a-Service):** Основной режим. Облачный мульти-тенант хостинг, управляемый командой Business Platform.
2. **On-premise:** Self-hosted решение на собственной инфраструктуре заказчика.
3. **VPS (Single Server):** Упрощенный вариант развертывания на одном сервере для небольших on-premise инсталляций.
4. **Cloud Agnostic:** Платформа совместима с любыми крупными облачными провайдерами (AWS, GCP, Azure, Yandex Cloud, Hetzner).

## 2. Рекомендуемая Production Архитектура (SaaS / Large On-premise)

Для сред с высокой нагрузкой (High Availability) используется масштабируемая архитектура:

- **Load Balancer (Балансировщик нагрузки):** Nginx, HAProxy или облачный балансировщик (AWS ALB).
- **API Servers (Серверы приложений):** 2+ инстанса Node.js/TypeScript сервисов. Поддерживают горизонтальное масштабирование (stateless).
- **Worker Servers:** Выделенные Node.js процессы (отдельные от API) исключительно для выполнения фоновых задач и очередей (BullMQ).
- **PostgreSQL:** Кластер баз данных (Primary + 1 или более Read Replicas).
- **Redis:** Redis Sentinel или Redis Cluster для кэширования, сессий и очередей.
- **File Storage:** S3-совместимое объектное хранилище (AWS S3, Yandex Object Storage). В On-premise используется **MinIO**.
- **CDN:** Cloudflare (или другой облачный CDN) для отдачи статических ассетов, изображений и кэширования публичных страниц CMS.
- **Monitoring:** Стэк Prometheus + Grafana + Loki, либо нативные облачные решения (Datadog, CloudWatch).

```mermaid
graph TD
    User((Users)) --> |HTTPS| CDN[CDN / Cloudflare]
    CDN --> LB[Load Balancer]
    
    subgraph Application Tier
        LB --> API1[API Node 1]
        LB --> API2[API Node N]
        Worker1[Worker Node 1]
        Worker2[Worker Node N]
    end
    
    subgraph Data Tier
        API1 --> Redis[(Redis Sentinel)]
        API2 --> Redis
        Worker1 --> Redis
        Worker2 --> Redis
        
        API1 --> DB_Pri[(PostgreSQL Primary)]
        API2 --> DB_Rep[(PostgreSQL Replica)]
        Worker1 --> DB_Pri
        Worker2 --> DB_Rep
        
        DB_Pri -.->|Replication| DB_Rep
    end
    
    subgraph Storage Tier
        API1 --> S3[(S3 / MinIO Storage)]
        API2 --> S3
        Worker1 --> S3
    end
```

## 3. Контейнеризация

Вся платформа поставляется в виде Docker-образов.
- **Docker:** Единый стандарт для упаковки всех сервисов (Backend, Workers, Frontend SSR).
- **Docker Compose:** Используется для локальной разработки (Development) и развертываний на одиночных серверах (VPS Mode).
- **Kubernetes (K8s):** Стандарт для масштабных SaaS и Enterprise On-premise развертываний. Мы предоставляем официальные **Helm Charts**.
- **Multi-stage Dockerfile:** Образы собираются через multi-stage процесс для получения минимального размера production image (установка только `devDependencies` на этапе билда и копирование артефактов в чистый образ с production `dependencies`).

## 4. Среды (Environment Tiers)

1. **Development (Локальная разработка):** Все запускается локально через `docker-compose up`. Hot-reload включен.
2. **Staging (Предпродакшен):** Полная копия Production-архитектуры. Используется для тестирования релиз-кандидатов (QA) перед раскаткой. Данные деперсонализированы (Anonymized).
3. **Production (Боевая среда):** Отказоустойчивое HA-развертывание. Реалные данные.

**Конфигурация:**
- На локальной машине используются `.env` файлы.
- В Production конфигурация поставляется через **Kubernetes Secrets** или **Docker Secrets**.
- **Строгое правило:** Никогда не коммитить секреты, ключи и пароли в Git-репозиторий.
- При старте приложение валидирует все обязательные переменные окружения и мгновенно падает (Fail Fast), если критических настроек не хватает.

## 5. Требования к инфраструктуре

**Минимальные требования VPS (Small On-premise / Single Server):**
- **CPU:** 4 cores
- **RAM:** 8 GB
- **Storage:** 50 GB SSD + внешнее объектное хранилище (S3/MinIO) для файлов.
- **OS:** Ubuntu 22.04 LTS (кросс-платформенно, но предпочтительно Linux. Платформа *не разворачивается* на Windows Server).

**Рекомендуемые требования (Production HA):**
- **API Servers:** 2 × 2 CPU, 4 GB RAM.
- **Worker Servers:** 1 × 2 CPU, 4 GB RAM.
- **PostgreSQL:** 1 × 4 CPU, 16 GB RAM + Replica.
- **Redis:** 1 × 2 CPU, 4 GB RAM.

## 6. Процесс непрерывной интеграции и доставки (CI/CD)

CI/CD пайплайны построены на базе GitHub Actions (или GitLab CI).

**Этапы пайплайна (Pipeline Steps):**
1. **Linting:** Проверка кода (ESLint, Prettier).
2. **Test:** Выполнение Unit и Integration тестов.
3. **Build:** Сборка TypeScript в JavaScript, сборка Frontend-ассетов.
4. **Security Scan:** Поиск уязвимостей в NPM-зависимостях (npm audit / Trivy).
5. **Deploy to Staging:** Автоматический деплой ветки `main` на Staging-сервер.
6. **E2E Tests:** Запуск End-to-End тестов (Playwright/Cypress) против Staging.
7. **Promote to Production:** Деплой в боевую среду (ручной триггер или авто-релиз по тегам).

```mermaid
graph LR
    Commit[Git Commit] --> Lint[Lint & SAST]
    Lint --> Tests[Unit/Int Tests]
    Tests --> Build[Docker Build]
    Build --> SecScan[Container Security Scan]
    SecScan --> Push[(Container Registry)]
    Push --> DepStaging[Deploy to Staging]
    DepStaging --> E2E[E2E Testing]
    E2E --> DepProd[Promote to Production]
```

## 7. Развертывание без простоев (Zero-Downtime Deployments)

Для обеспечения непрерывной доступности сервиса 24/7 применяются следующие практики:
- **Blue/Green Deployment & Rolling Updates:** Новая версия приложения поднимается параллельно со старой. Трафик переключается только после успешного прохождения Readiness probes новым контейнером.
- **Миграции БД (Database Migrations):** Запускаются как отдельный шаг (pre-deploy) *до* обновления кода серверов. Все миграции должны быть строго обратно-совместимыми, чтобы старый код мог безопасно работать с обновленной схемой БД.
- **Автоматический откат (Rollback):** Если health check новой версии завершается с ошибкой, Kubernetes/Оркестратор отменяет релиз.
- **Feature Flags:** Крупные изменения прячутся за флагами. Код разворачивается, но фича становится доступна пользователям только после активации флага администратором.

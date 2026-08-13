# Business Platform: Local Node - Linux Profile

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## Назначение
Профиль на базе Linux (предпочтительно Ubuntu Server или Debian) является **рекомендуемым** и приоритетным профилем для развертывания локальных узлов. Он обеспечивает высокую стабильность, предсказуемость, минимальный overhead и идеальную среду для контейнеризации.

## Headless Mode (Безголовый режим)
Локальный узел на базе Linux разворачивается исключительно в режиме Headless (без графического интерфейса). Управление узлом осуществляется:
- Из центральной панели управления (Cloud Dashboard).
- Локально через веб-интерфейс, предоставляемый Local API Gateway (Admin UI).
- По SSH (только для инженеров 3-й линии).

## Развертывание через Docker
В отличие от Windows-профиля, архитектура на Linux строится на базе Docker-контейнеров, управляемых через Docker Compose или легковесные оркестраторы (K3s).

```mermaid
graph TD
    subgraph Linux Host (Mini PC)
        subgraph Docker Compose
            A[Gateway / Nginx]
            B[Node.js App / Edge Worker]
            C[PostgreSQL / Local DB]
            D[AI / OCR Python Worker]
            E[Redis / Local Queue]
            
            A --> B
            B --> C
            B --> E
            D --> C
            D --> E
        end
        F[Hardware Devices: USB / Network]
        B -.->|Device Mount| F
    end
```

### Преимущества Docker на Linux:
1. **Изоляция**: СУБД, кэш и приложение полностью изолированы.
2. **Обновления**: Обновление платформы сводится к скачиванию новых Docker Image и выполнению `docker-compose up -d`.
3. **Проброс устройств**: Простая передача прав на `/dev/ttyUSB0` или камер в контейнер.

## Использование PostgreSQL
В качестве базы данных по умолчанию для Linux-профиля используется PostgreSQL.
- Настраивается легковесный профиль настроек PostgreSQL (ограничение `shared_buffers`, `work_mem`), оптимизированный под ресурсы Mini PC (4-8 GB RAM).
- Используется локальное резервное копирование с последующей отправкой в облако (S3).
- Все таблицы синхронизируются через специализированный Edge Sync Engine.

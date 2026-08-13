# Branding Architecture

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

## 1. Название

Техническое и продуктовое имя до отдельного решения владельца — **Business Platform**. Код, документация и UI не переименовываются автоматически. Коммерческое имя оформляется отдельным решением с migration plan для package names, domains, metadata и installed clients.

## 2. Набор brand assets

Канонический комплект хранится в `assets/brand/`:

Статус текущего комплекта: **утверждённый raster package `1.0.0`** на основе JPG, предоставленного владельцем проекта 14 августа 2026 года. Оригинал хранится без изменений в `logo-master.jpg`; производные PNG/ICO удаляют только фон, нормализуют safe area и размеры. SVG остаётся целевым форматом для отдельной ручной векторизации и после утверждения должен повысить версию комплекта.

| Asset | Назначение | Рекомендуемый master format |
|---|---|---|
| `logo-master` | основной логотип | JPG owner source; SVG target |
| `logo-monochrome` | одноцветная печать/контраст | PNG; SVG target |
| `logo-icon` | компактный знак | transparent PNG; SVG target |
| `favicon` | browser tabs/bookmarks | SVG + generated ICO/PNG |
| `app-icon` | Desktop/Mobile/PWA | generated PNG 1024×1024 |
| `logo-on-dark` | тёмный фон | generated PNG |
| `logo-on-light` | светлый/бежевый фон | generated PNG |

Файлы изображений не встраиваются base64 в Markdown и не копируются по модулям. Производные размеры генерируются из master assets build-scriptом.

## 3. Asset manifest

`assets/brand/brand-assets.json` содержит версию, пути, mime type, checksum, минимальные размеры, safe area и допустимые background tokens. Клиенты читают manifest на build-time; tenant branding хранится отдельно и не заменяет platform assets в системных/security экранах без entitlement и политики white-label.

## 4. Правила использования

- Цвета берутся только из semantic tokens дизайн-системы.
- Логотип не растягивается, не перекрашивается component CSS и не размещается без safe area.
- `logo-on-dark` используется только на проверенных dark surfaces; `logo-on-light` — на beige/light surfaces.
- Alt text передаёт имя продукта; декоративный icon имеет пустой accessible label.
- Favicon/app icons генерируются с визуальной проверкой на малых размерах.

## 5. Версионирование и доставка

Изменение master logo повышает brand asset version, обновляет checksums и проходит visual regression для Login, Sidebar, Email, PDF, PWA, Desktop и Mobile shells. Update cycle одинаков для Windows/Linux Server; OS-specific packaging касается только форматов icons/installers.

## 6. Безопасность

Загружаемые tenant assets проверяются по MIME/signature, размеру и SVG sanitization; внешние ссылки и scripts запрещены. Оригинал, оптимизированная версия и audit metadata хранятся раздельно.

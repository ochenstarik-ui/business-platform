# ADR-014: Design and Brand Baseline

## Status

Accepted

## Date

2026-08-13

## Context

Прежний dark-first Indigo baseline противоречит принятому визуальному направлению Business Platform: спокойный premium B2B interface для длительной работы. Компоненты также не должны зависеть от raw colour values.

## Decision

- default theme — Light;
- primary — deep natural Green;
- accent — Gold;
- neutral — Black/Graphite;
- application background — Warm Beige, не pure white;
- Dark Theme сохраняется как дополнительная;
- компоненты используют только semantic tokens из `37-DESIGN-SYSTEM.md`;
- техническое имя остаётся `Business Platform` до отдельного решения владельца;
- brand assets хранятся/версионируются по `BRANDING-ARCHITECTURE.md` и manifest.

## Consequences

- Indigo/dark-first значения удаляются из нормативных документов;
- visual regression и contrast tests выполняются для Light/Dark;
- смена коммерческого имени или master logo является отдельным управляемым изменением;
- Pilot 1 получает базовые theme/components, но не включает deferred domain modules только из-за наличия их UI patterns.

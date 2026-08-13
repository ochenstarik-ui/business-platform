# ADR-015: Unified Hardware Integration Framework

## Status

Accepted

## Date

2026-08-13

## Context

Attendance, POS, fiscal, warehouse и payment equipment требуют одинаковых механизмов discovery, health, commands, offline queue, diagnostics и audit. Отдельный framework для каждого класса устройств дублировал бы security и delivery semantics.

## Decision

Создать единый Hardware Integration Framework. Access Device Connector является одним adapter category наряду с POS/fiscal equipment, barcode/document scanners, printers, scales, payment и warehouse terminals.

Adapter исполняется через Desktop Runtime/Local Worker или Local Node gateway. Core принимает versioned normalized events и не загружает vendor SDK. Конкретный vendor adapter реализуется только после появления реального hardware/SDK и bench acceptance.

Local storage остаётся non-authoritative: cache, offline queue, sync state, temporary jobs и device state.

## Consequences

- общие lifecycle, health, diagnostics, idempotency, security и audit;
- non-idempotent commands требуют acknowledgement model;
- доменные модули владеют business meaning, framework — транспортом/device state;
- framework и adapters остаются Pilot 1 Deferred.

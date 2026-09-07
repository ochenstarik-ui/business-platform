#!/usr/bin/env bash
# Детерминированные сканеры по репозиторию. Дополняет LLM-аудит панели.
# Прогон целиком:   agents/audit/security/scan.sh
# Только по диффу:   agents/audit/security/scan.sh <BASE_SHA> <HEAD_SHA>
set -uo pipefail
cd "$(git rev-parse --show-toplevel)"
RULES="agents/audit/security/semgrep-krona.yml"
FAIL=0

echo "== Semgrep: наши правила =="
if command -v semgrep >/dev/null 2>&1; then
  semgrep scan --config "$RULES" --error --quiet . || FAIL=1
  echo "== Semgrep: community TS + security (правила тянутся из реестра, код не выгружается) =="
  semgrep scan --config p/typescript --config p/security-audit --quiet . || true
else
  echo "  semgrep не установлен — пропуск"
fi

echo "== gitleaks: секреты =="
if command -v gitleaks >/dev/null 2>&1; then
  gitleaks detect --no-banner --redact -v || FAIL=1
else
  echo "  gitleaks не установлен — пропуск"
fi

echo "== npm audit: зависимости (prod) =="
npm audit --omit=dev || true

echo "== osv-scanner: зависимости (если есть) =="
if command -v osv-scanner >/dev/null 2>&1; then
  osv-scanner --lockfile=package-lock.json || true
else
  echo "  osv-scanner не установлен — пропуск (npm audit покрывает базово)"
fi

[ "$FAIL" = 0 ] && echo "ИТОГ: блокирующих находок нет" || echo "ИТОГ: есть находки (см. выше)"
exit "$FAIL"

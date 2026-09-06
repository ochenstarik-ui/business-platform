# Задание: поставить детерминированные сканеры на сервере (аги ставит)

Сервер `192.168.1.81`, юзер `ochenstarik`. Поставить бесплатные сканеры для
аудита — они дополняют LLM-панель (ловят паттерны детерминированно). Ставим:
**Semgrep** (SAST), **gitleaks** (секреты), **osv-scanner** (зависимости).
`npm audit` встроен, ставить не надо.

Всё из **официальных источников**, ничего лишнего в систему.

## 1. Semgrep (SAST)
Предпочтительно через pipx (изолированно):
```bash
python3 -m pip install --user pipx 2>/dev/null; python3 -m pipx ensurepath 2>/dev/null || true
pipx install semgrep || python3 -m pip install --user semgrep
semgrep --version        # проверка
```

## 2. gitleaks (секреты)
Официальный релиз с GitHub (Go-бинарь). Берём последнюю версию:
```bash
mkdir -p ~/.local/bin
URL=$(curl -s https://api.github.com/repos/gitleaks/gitleaks/releases/latest \
  | grep -o 'https://[^"]*linux_x64.tar.gz' | head -1)
curl -sSL "$URL" -o /tmp/gitleaks.tgz
tar -xzf /tmp/gitleaks.tgz -C ~/.local/bin gitleaks
chmod +x ~/.local/bin/gitleaks
gitleaks version         # проверка
```

## 3. osv-scanner (зависимости, опционально)
```bash
URL=$(curl -s https://api.github.com/repos/google/osv-scanner/releases/latest \
  | grep -o 'https://[^"]*linux_amd64' | grep -v '\.' | head -1)
curl -sSL "$URL" -o ~/.local/bin/osv-scanner && chmod +x ~/.local/bin/osv-scanner
osv-scanner --version || echo "osv не критичен — npm audit покрывает базово"
```

## 4. Проверка прогона на репозитории
```bash
cd "/srv/projects/Agent projects/business-platform" && git pull --ff-only
agents/audit/security/scan.sh 2>&1 | tail -40
```
Должны отработать Semgrep (наши правила + community), gitleaks, npm audit.
Наше правило про деньги должно поймать `Number(...revenueMinor)` в
`packages/ui/src/dashboard/RevenueOrdersChart.tsx` — это известная находка C-1,
на ней и проверишь, что сканер работает.

## Границы
- Ставить только из официальных источников выше. Ничего больше в систему не
  тянуть. Секреты/токены — никуда не выводить.
- `~/.local/bin` должен быть в PATH (проверь `echo $PATH`; при нужде добавь в
  `~/.profile`). Для крона обёртки уже грузят своё окружение.
- Системные файлы не править без бэкапа.

## Отчёт
Версии `semgrep`/`gitleaks`/`osv-scanner`; хвост вывода `scan.sh` (поймал ли
правило про деньги C-1). Секреты в вывод не включать.

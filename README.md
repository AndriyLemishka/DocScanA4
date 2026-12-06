# DocScan A4 — Оцифровування маршрутних листів

Chrome-розширення для автоматичного пошуку країв А4, вирівнювання перспективи, регульованої фільтрації шуму та друку у фірмовому форматі TermoUnion (`driver.tun.com.ua`).

## Встановлення та оновлення через PowerShell

Виконай у PowerShell (ця ж команда підходить і для подальших оновлень):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/AndriyLemishka/DocScanA4/main/install.ps1 | iex"
```

## Підключення в Google Chrome

1. Відкрий `chrome://extensions`
2. Увімкни **Режим розробника** (праворуч угорі)
3. Натисни **Завантажити розпаковане** → встав скопійований шлях (`%LOCALAPPDATA%\DocScanA4\extension`)
4. При оновленні достатньо знову запустити команду вище і натиснути **↻ (Оновити)** на картці **DocScan A4**.

# Street Drift Online — Full Production Development System & Audit

Дата актуализации: 2026-12-29  
Стек: React 19, Vite 8, TypeScript 7, Tailwind CSS 4, Three.js 0.188, Express 4, Colyseus 0.18 (Schema 5.0), детерминированная физика Pacejka (120 Гц локально / 60 Гц авторитарно на сервере).

---

## 1. Отобранные AI Agent Skills, MCP-серверы и QA-инструменты

Отобрано 9 непересекающихся инструментов, закрывающих полный цикл разработки, 3D-пайплайна, мультиплеера, браузерной проверки и профилирования.

| № | Инструмент | Назначение | Установка |
|---|------------|------------|-----------|
| 1 | `awesome-gamedev-agent-skills` | Каталог 80+ игровых skills (физика, гейм-цикл, Three.js, оптимизация). | `git clone https://github.com/gamedev-skills/awesome-gamedev-agent-skills` |
| 2 | `three.js-skills` (`wolffe/three.js-skills`) | Паттерны Three.js/WebGL: PBR, тени, dispose, shader-оптимизация. | `git clone https://github.com/wolffe/three.js-skills` |
| 3 | `colyseus/skill` | Актуальные контракты Colyseus 0.18+ (`Schema 5.0`, `setFixedTimestep`, `allowReconnection`, callbacks). | `git clone https://github.com/colyseus/skill` |
| 4 | `blender-mcp` | Интеграция AI-агента с Blender для импорта/чистки высокополигональных кузовов, LOD, UV и экспорта GLB. | `uvx blender-mcp` |
| 5 | `@playwright/mcp` | Автоматизированное E2E-тестирование UI, управления и длительных прогонов в Chromium. | `npx @playwright/mcp@latest` |
| 6 | `chrome-devtools-mcp` | Трассировка производительности, GPU/frame timing, heap snapshots и диагностика WebGL/утечек. | `npx chrome-devtools-mcp@latest` |
| 7 | `gltf-transform` | CLI-сжатие, Draco/Meshopt, слияние текстур и аудит бюджетов GLB-ассетов. | `npm i -g @gltf-transform/cli` |
| 8 | `repomix` | Упаковка модулей проекта в компактный контекст для межмодульного аудита. | `npx repomix` |
| 9 | `tsx` + встроенные Node/Playwright QA-сьюты | Детерминированный прогон физики, мирового пайплайна, Colyseus-мультиплеера и браузерного endurance QA. | Уже настроено (`tests/*`) |

---

## 2. Матрица ролей автономной мультиагентной разработки (9 ролей)

| Роль | Зона ответственности | Ключевые файлы | Контракт на границе |
|------|----------------------|----------------|---------------------|
| **Lead / Architect** | Общая архитектура, инварианты, запрет MVP-заглушек, чистота `src/shared/`. | `src/shared/*`, `package.json`, `docs/*` | `src/shared/` без импортов DOM и Three.js. |
| **Vehicle Systems** | 17 заводских JDM-конфигураций, пропорции кузовов, подкапотка, подвеска, тормоза, интерьер, заводские регулировки (без тюнинга/свапов). | `src/shared/vehicles/*`, `src/game/vehicles.ts` | `VehicleConfig`, `FactorySetupValues`, `validateAndClampSetup`. |
| **World Generation** | OSM/DEM пайплайн (Чуйский тракт), сплайны, банковка, коллайдер полотна/обочин, ГОСТ-знаки, ограждения, чанки, GLB-экспорт. | `src/shared/tracks/*`, `src/game/worldTrackScene.ts`, `scripts/*` | `TrackData`, `TrackSample`, `ChunkCollider`. |
| **Graphics & Rendering** | PBR-материалы, sky dome, PMREM environment, тени, графические пресеты, контроль WebGL-контекста. | `src/game/DriftEngine.ts`, `src/game/graphicsSettings.ts` | `onContextLost` / `onContextRestored`, полный `dispose()`. |
| **Multiplayer & Backend** | Авторитарный сервер Colyseus 0.18, 60 Гц симуляция, reconciliation, interpolation, anti-cheat, reconnect. | `server.ts`, `src/server/DriftRoom.ts`, `src/shared/multiplayer/*`, `src/game/netcode/*` | `protocol.ts`, `DriftRoomState` (Schema 5.0). |
| **UI / UX** | Гараж, заводские регулировки, HUD, онлайн-лобби, Track Builder, Summary, ErrorBoundary, адаптив и доступность клавиш. | `src/components/*`, `src/App.tsx` | Никаких перекрывающихся панелей и «мёртвых» кнопок. |
| **QA & Automation** | Регрессия физики (17 авто), целостность трасс/чанк-швов, онлайн-стресс (2–8 игроков), Chromium endurance и онлайн E2E. | `tests/physicsSuite.ts`, `tests/worldPipelineTest.ts`, `tests/multiplayerSuite.ts`, `tests/e2e/*` | Выход с кодом `0`, 0 console/page/HTTP ошибок. |
| **Performance** | Бюджет draw calls, dispose геометрий/материалов/InstancedMesh/текстур, стабильный JS Heap. | `src/game/worldTrackScene.ts`, `src/game/vehicles.ts`, `src/game/DriftEngine.ts` | Плоский профиль heap (`Δ ≈ 0 MB`) в длительных сессиях. |
| **Integration** | Связка `App.tsx` ↔ `DriftEngine` ↔ `NetworkClient` ↔ `localStorage`, сборка и линт. | `src/App.tsx`, `src/main.tsx`, `vite.config.ts` | `compile_applet` + `lint_applet` проходят совместно без ошибок. |

---

## 3. Аудит дефектов и корневые причины (включая симптом «возврат в меню после ~500 м»)

### 3.1 Проверка геометрии и физики на Чуйском тракте
- Все 4 трассы совпадают с метаданными `TRACK_CATALOG` (`diff = 0`):
  - `chuysky_tract`: **4276 м** (8 чанков, 388.7 КБ GLB, 5696 треугольников коллайдера, `max |carY - triY| = 0.000 мм`, 16 ГОСТ-знаков, 15 ограждений, 4 перекрёстка, 8 дрифт-зон).
  - `kamchatka_pass`: **2416 м**.
  - `hakone_touge`: **1730 м**.
  - `pacific_coast`: **2082 м**.
- Сплошной скан коллайдера Чуйского тракта (`±5.5 м` по ширине на каждом сегменте): `misses = 0`, `badNormals = 0`, `sReversals = 0`.
- Непрерывный прогон 300 с через все 7 межчанковых границ (`583 → 1165 → 1742 → 2324 → 2901 → 3483 → 4066 → 4126.8 м`): `maxYStep = 0.106 м`, `maxSJump = 0.67 м`, `nanIssues = 0`.

### 3.2 Найденные и исправленные реальные дефекты
1. **Случайный выход / нажатие сфокусированных кнопок при вождении (`Enter`/`Space`)** — исправлено в `DriftEngine.ts`: при переходе в `playing` снимается фокус с активного DOM-элемента, а `Enter`/`Space` блокируются от активации кнопок во время заезда.
2. **Незащищённый `rAF`-цикл и отсутствие `ErrorBoundary`/`webglcontextrestored`** — добавлен `ErrorBoundary.tsx`, обёртка `try/catch` в `DriftEngine.loop()`, а также обработчик `webglcontextrestored` для автоматического возврата к рендеру.
3. **Несбрасываемый флаг `finishTriggered` при смене трассы** — сброс `this.finishTriggered = false` добавлен в `DriftEngine.setTrack()`.
4. **Рассинхрон `trackIndex`/`sample`/`bank`/`slope` после серверной коррекции** — `VehicleController.applyAuthoritativeCorrection()` теперь пересчитывает проекцию на сплайн через `findClosestTrackPoint`.
5. **Утечки GPU-ресурсов при переключении трасс / dispose** — в `DriftEngine.dispose()` освобождаются `skyDome.geometry`, `skyMat` и `scene.environment`; в `worldTrackScene.ts` все `InstancedMesh` (`posts`, `refls`, `trunks`, `cLowM`, `cMidM`, `cTopM`, `rocks`) переведены на `trackRes(...)`.
6. **Перекрытие HUD в мультиплеере и устаревшие заглушки «Этап F5»** — `HudOverlay` скрывает дублирующую правую карточку очков при `isMultiplayer={true}`; режимы `drift_battle` и `tandem_drift` активированы в `GarageOverlay.tsx` и маршрутизируются напрямую в `MultiplayerModal` с предустановленным `initialMode`.
7. **Глобальный ключ рекорда вместо поканального (по трассам)** — `App.tsx` переведён на `sdo_best_scores_v2` с автоматической миграцией старого `sdo_best_score_chuysky_v1` в `chuysky_tract`.
8. **UX модальных окон** — добавлено закрытие по `Escape` в `TrackBuilderModal`, `CarGalleryModal`, `MultiplayerModal`; сохранение ника в `localStorage` (`sdo_mp_nickname_v1`).
9. **Гонка инициализации Colyseus 0.18 при входе из браузера (`Cannot read properties of undefined (reading 'get')`)** — выявлена живым двухбраузерным E2E-тестом: `client.create()/joinById()` разрешался до прихода первого бинарного патча `ROOM_STATE`. В `NetworkClient.ts` добавлены обработчик `joined_ack`, `waitForReady()` и защитные проверки `state?.players`; в `App.tsx` добавлен безопасный fallback и гарантированный вызов `leaveMultiplayer()` при ошибке входа.

---

## 4. Статус подсистем и честная дорожная карта

### Готово и проверено
- **Физика**: 120 Гц Pacejka, стабильное сцепление на асфальте, отсутствие подпрыгиваний (`maxHeave = 0.00 mm`), все 17 заводских JDM-машин.
- **Автомобили**: 17 моделей с детализацией кузова, колёс, подвески, тормозов, двигателя и интерьера; строго заводские регулировки без тюнинга/свапов.
- **Мир**: Реальный OSM/DEM пайплайн для Чуйского тракта (4.28 км, 8 чанков, GLB-экспорт).
- **Мультиплеер**: Colyseus 0.18 + Schema 5.0, авторитарный тик 60 Гц, reconciliation, interpolation, anti-cheat, disconnect/reconnect (25 с), стресс 8/8 игроков.
- **Персистенция**: `localStorage` для гаража, заводских настроек, покраски, рекордов по каждой трассе, качества графики и ника мультиплеера.

### Открытый бэклог следующего уровня (честно зафиксировано)
1. **OSM/DEM пайплайн для оставшихся 3 трасс** (`kamchatka_pass`, `hakone_touge`, `pacific_coast`) — сейчас они построены на аналитических профилях трасс, а не на выгруженных DEM/OSM тайлах.
2. **Внешние лицензированные высокополигональные GLB-модели автомобилей** (Fab / CGTrader / Sketchfab / BlendKit) — пайплайн экспорта/импорта GLB готов, сами коммерческие ассеты требуют внешней лицензии и ручной закупки/поставки в репозиторий.
3. **Серверная таблица рекордов с постоянной БД** — сейчас глобальные рекорды хранятся локально на устройстве (`sdo_best_scores_v2`), тогда как очки онлайн-заездов считаются авторитарно на сервере.

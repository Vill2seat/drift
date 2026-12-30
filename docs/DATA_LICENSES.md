# Лицензии и атрибуция геоданных (World Generation Pipeline)

Пайплайн генерации локаций **Street Drift Online** (`scripts/worldPipeline/`) поддерживает работу с реальными открытыми геоданными при обязательном соблюдении условий лицензий.

## Используемые источники данных

| Источник | Назначение | Лицензия | Обязательная атрибуция |
|---|---|---|---|
| **OpenStreetMap (Overpass API)** | Осевые линии дорог, ширина, число полос, типы покрытия, перекрёстки, теги перевала | **ODbL 1.0** | `© OpenStreetMap contributors (ODbL)` — https://www.openstreetmap.org/copyright |
| **Copernicus DEM GLO-30 (COP30)** | Цифровая модель рельефа (30 м) для высот дороги, уклонов и окружающего ландшафта | **ESA Free & Open Access** | `European Space Agency (ESA). Copernicus Global Digital Elevation Model (GLO-30).` — https://dataspace.copernicus.eu/ |
| **OpenTopography** | REST API доступа к растрам Copernicus DEM GLO-30 (`outputFormat=AAIGrid`) | **OpenTopography API Terms** | `Distributed by OpenTopography (COP30 API)` — https://opentopography.org/ |
| **OSM2World** | Опциональный локальный конвертер дополнительных 3D-объектов из OSM | **LGPL-3.0** (инструмент), данные — **ODbL** | Указывается при включении внешнего вывода OSM2World — https://osm2world.org/ |

## Требования к распространению
1. В каждом экспортируемом пакете трассы (`public/tracks/<location>/`) автоматически генерируется файл `ATTRIBUTION.md` и секция `attribution` в `manifest.json`.
2. В интерфейсе **Track Builder** в приложении отображается обязательная строка атрибуции источников.
3. При запуске онлайн-загрузки (`npx tsx scripts/worldPipeline/run.ts --location <id> --live`) ключ `OPENTOPOGRAPHY_API_KEY` передаётся только через переменную окружения (`.env`), никогда не хранится в коде.
4. По умолчанию воспроизводимая сборка работает с локальным проверенным снимком координат (`scripts/worldPipeline/snapshots/chuysky_chike_taman.json`), привязанным к реальным координатам перевала Чике-Таман (`50.6444° N, 86.3127° E`, Р-256).

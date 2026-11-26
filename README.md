# 🪐 Orbita AI — сайт нейросети

[![Deploy to Render](https://img.shields.io/badge/Deploy%20to%20Render-4646FF?style=for-the-badge&logo=render)](https://dashboard.render.com/blueprint/new?repo=https://github.com/arhangel3/Orbita-ai)

Отдельный сайт с работающим чатом-нейросетью. **Полностью бесплатно, без API-ключей, без установки на компьютер пользователя.**

Стек: чистый Python 3.9+ (стандартная библиотека) + HTML/CSS/JS. Зависимостей нет.

## Как это устроено

```
Браузер пользователя → ваш сервер (server.py) → Pollinations AI (бесплатная LLM)
```

- Пользователь открывает сайт и сразу пишет в чат — **ничего не качает и не вводит**.
- Ваш сервер проксирует запросы к бесплатному API Pollinations AI.
- Сервером может быть **любой хостинг** — не обязательно ваш ПК.

## Запуск локально (для проверки)

```bash
cd orbita-ai
python server.py
```
Откройте http://localhost:8080

## Деплой на бесплатный хостинг

Сайт — обычное Python-приложение. Подойдёт любой хостинг с Python.
Ниже — бесплатные варианты, от простого к сложному.

### Вариант 1 — Render.com (бесплатно, проще всего)

1. Залейте папку `orbita-ai` в GitHub-репозиторий.
2. Зайдите на [render.com](https://render.com) → **New → Web Service**.
3. Подключите репозиторий.
4. Настройки:
   - **Runtime:** Python
   - **Build Command:** *(оставьте пустым)*
   - **Start Command:** `python server.py`
   - **Plan:** Free
5. Deploy. Через 2–3 минуты получите адрес вида `https://orbita-ai.onrender.com`.

Файл `render.yaml` уже лежит в проекте — Render подхватит настройки сам.

> ⚠️ Бесплатный тариф Render «засыпает» после 15 минут без запросов. Первый
> запрос после сна занимает ~30 секунд. Для рекламы лучше платный ($7/мес)
> или вариант 2.

### Вариант 2 — VPS (300–500 ₽/мес, стабильно)

Подходит Timeweb, Beget, aeza, Hetzner.

```bash
# 1. Скопировать проект
scp -r orbita-ai user@ВАШ_IP:/opt/

# 2. Зайти на сервер
ssh user@ВАШ_IP

# 3. Запустить
cd /opt/orbita-ai
nohup python3 server.py > orbita.log 2>&1 &

# 4. Автозапуск при перезагрузке (systemd)
sudo tee /etc/systemd/system/orbita.service > /dev/null <<'EOF'
[Unit]
Description=Orbita AI
After=network.target

[Service]
WorkingDirectory=/opt/orbita-ai
ExecStart=/usr/bin/python3 /opt/orbita-ai/server.py
Restart=always
Environment=PORT=8080

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl enable --now orbita
```

Nginx + бесплатный SSL:

```nginx
server {
    server_name ВАШ_ДОМЕН.ru www.ВАШ_ДОМЕН.ru;
    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_buffering off;   # обязательно для стриминга
    }
}
```
```bash
sudo certbot --nginx -d ВАШ_ДОМЕН.ru -d www.ВАШ_ДОМЕН.ru
```

### Вариант 3 — Docker (любой хостинг с Docker)

```bash
docker build -t orbita-ai .
docker run -d -p 8080:8080 --name orbita orbita-ai
```

`Dockerfile` уже в проекте.

### Вариант 4 — PythonAnywhere / Railway / Fly.io

Тоже подходят: приложение слушает `0.0.0.0:$PORT` (порт берётся из переменной
окружения `PORT`), поэтому конфигурируется под любую платформу.

## Бесплатная нейросеть

По умолчанию используется **Pollinations AI** — публичный бесплатный API без
регистрации и ключей. Модель по умолчанию: `openai-fast` (GPT-OSS 20B).

Особенности:
- Лимиты на анонимные запросы (могут быть очереди в часы пик).
- Если нужно больше мощности — зарегистрируйтесь на
  [enter.pollinations.ai](https://enter.pollinations.ai) и получите ключ, либо
  подключите свой провайдер (см. ниже).

### Подключить своего провайдера (опционально)

Создайте `.env` рядом с `server.py`:

```env
OPENROUTER_API_KEY=sk-or-v1-...
# или
OPENAI_API_KEY=sk-...
# или
GROQ_API_KEY=gsk_...
```

При наличии ключа сервер автоматически переключится на него, а Pollinations
перестанет использоваться. Ключ хранится **только на сервере** — пользователи
сайта его не видят и ничего не вводят.

## Что уже есть

- ✅ Лендинг: hero, возможности, как работает, тарифы, FAQ, CTA, футер
- ✅ Рабочий чат со стримингом ответов (без ключей и настроек)
- ✅ Markdown-рендер: код, списки, таблицы, ссылки
- ✅ SEO: title, description, OG, Twitter, JSON-LD, canonical
- ✅ robots.txt, sitemap.xml, favicon
- ✅ Адаптив под мобильные
- ✅ Анимированный звёздный фон
- ✅ Готовые конфиги: Dockerfile, render.yaml, Procfile

## Замена домена

Перед деплоем замените `orbita-ai.ru` на ваш домен в:
- `public/index.html` (canonical, og:url, og:image)
- `public/robots.txt`
- `public/sitemap.xml`

## Структура

```
orbita-ai/
├── server.py          # бэкенд: статика + прокси к LLM
├── Dockerfile         # для Docker-хостингов
├── render.yaml        # авто-конфиг Render.com
├── Procfile           # для Railway/Heroku-совместимых
├── .env.example       # опциональные ключи провайдеров
├── public/
│   ├── index.html     # лендинг + чат
│   ├── styles.css     # стили
│   ├── app.js         # логика чата
│   ├── robots.txt
│   ├── sitemap.xml
│   └── favicon.svg
└── ads/               # рекламный пакет
```

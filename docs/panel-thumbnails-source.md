# Источник и сборка миниатюр

Миниатюры берутся из встроенных карточек второй программы: https://vaso80pupkin-art.github.io/-/. При первом копировании на странице было 54 карточки; исходный сайт и изображения не изменялись. В Scanlog файлы находятся в `assets/panel-thumbnails/`, а каталог подключает их через `manifest.js`.

Сопоставление выполняется по каноническому артикулу Scanlog: исходный `K01-53H` преобразуется в `K01-53N`; внутренний ключ Scanlog `254M` отображается как `K01-254M`.

## Обновление миниатюр

Сборщик `scripts/build_panel_thumbnails.py` читает массив `DATA` исходной страницы, декодирует вложенные изображения и создаёт файлы и `manifest.js`. Ручное редактирование манифеста не требуется. Локально запустить его можно из корня репозитория командой `npm run build` (или `npm run build:thumbnails`). При сетевой ошибке доступен режим с сохранённой HTML-копией: `python3 scripts/build_panel_thumbnails.py --source-file путь/к/странице.html`.

GitHub Pages workflow `.github/workflows/pages.yml` запускает `npm run build` перед каждой публикацией в `main`, затем публикует сайт вместе с обновлёнными миниатюрами. Если исходный сайт изменился, но в Scanlog не было нового коммита, workflow можно запустить вручную в GitHub Actions: **Build and deploy Pages → Run workflow**. Сам исходный сайт не посылает Scanlog уведомления об изменениях.

Тесты сборщика запускаются командой `npm run test:build` и автоматически входят в CI. Сборщик не удаляет старые файлы изображений из рабочей копии.


Настройка источника **GitHub Actions** обязательна для custom workflow. Официальные инструкции GitHub: https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages и https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site.

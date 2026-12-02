import { useEffect, useState } from 'react';
import {
  EDITABLE_MODAL_IDS,
  MODAL_LABELS,
  normalizeContent,
  resetContent,
  saveContent,
  useContent,
} from '../data/contentStore';
import type {
  ContentMap,
  EditableModalId,
  ModalContent,
} from '../data/contentStore';
import {
  normalizeLinks,
  resetLinks,
  saveLinks,
  useTileLinks,
} from '../data/linkStore';
import type { TileLinksMap } from '../data/linkStore';
import {
  detectStorage,
  ensurePublished,
  getStorageInfo,
  publishContent,
} from '../data/remoteContent';
import type { StorageInfo } from '../data/remoteContent';
import { migrateDataUrls, setUploadsPassword } from '../data/uploads';
import { blocksToHtml, htmlToBlocks } from '../data/html';
import { ModalBlocks } from '../components/ModalBlocks';
import { RatingTable } from '../components/RatingTable';
import { AdminGate } from './AdminGate';
import { BlockEditor } from './BlockEditor';
import { RichTextEditor } from './RichTextEditor';
import { RatingEditor } from './RatingEditor';
import { Field, TextInput } from './AdminFields';

type EditorTab = EditableModalId | 'rating';
type Status = { kind: 'ok' | 'error'; text: string };

const TABS: EditorTab[] = [...EDITABLE_MODAL_IDS, 'rating'];

const TAB_LABELS: Record<EditorTab, string> = {
  ...MODAL_LABELS,
  rating: 'Настройки рейтинга',
};

const clone = <T,>(value: T): T =>
  typeof structuredClone === 'function'
    ? structuredClone(value)
    : (JSON.parse(JSON.stringify(value)) as T);

const EditorScreen = ({ adminPassword }: { adminPassword: string }) => {
  const published = useContent();
  const publishedLinks = useTileLinks();
  const [draft, setDraft] = useState<ContentMap>(() => clone(published));
  const [linkDraft, setLinkDraft] = useState<TileLinksMap>(() =>
    clone(publishedLinks),
  );
  const [activeTab, setActiveTab] = useState<EditorTab>('info');
  const [status, setStatus] = useState<Status | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showPreview, setShowPreview] = useState(true);
  // Куда сервер реально пишет правки: PostgreSQL / именованный том / опасный
  // файл без тома. Показываем администратору, чтобы потери не повторялись.
  const [storage, setStorage] = useState<StorageInfo | null>(getStorageInfo());
  // Для каждой страницы по умолчанию открыт визуальный редактор, как в
  // текстовом процессоре; можно переключиться на структурные блоки
  // (там же создаются разделы и подразделы со скрывающимися списками).
  const [contentMode, setContentMode] = useState<'visual' | 'blocks'>('visual');
  // HTML, который пользователь набрал в визуальном редакторе. Храним отдельно
  // от блоков, чтобы редактор не перезаписывал DOM на каждом нажатии клавиши,
  // а блоки при этом обновлялись через `htmlToBlocks` без потери структуры.
  const [visualDrafts, setVisualDrafts] = useState<
    Partial<Record<EditableModalId, string>>
  >({});

  // Сервер прислал новую версию (например, правки с другого устройства),
  // а несохранённых изменений нет — подхватываем её в черновик.
  useEffect(() => {
    if (!dirty) {
      setDraft(clone(published));
      setLinkDraft(clone(publishedLinks));
      // Серверная версия важнее незавершённого HTML визуального редактора.
      setVisualDrafts({});
    }
  }, [published, publishedLinks, dirty]);

  // Первый вход в админку после появления серверного хранения: если на
  // сервере ещё пусто, публикуем правки, сохранённые в этом браузере.
  useEffect(() => {
    setUploadsPassword(adminPassword);
    void ensurePublished(adminPassword);
  }, [adminPassword]);

  // Узнаём у сервера, переживут ли правки пересоздание контейнера.
  // Опрашиваем периодически: сервер умеет переподключаться к PostgreSQL
  // самостоятельно, и предупреждение должно исчезнуть без перезагрузки.
  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      void detectStorage().then((info) => {
        if (!cancelled && info) {
          setStorage(info);
        }
      });
    };
    refresh();
    const timer = window.setInterval(refresh, 30000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  // Предупреждаем о закрытии/перезагрузке страницы с несохранёнными правками,
  // чтобы часы работы в редакторе не пропали из-за случайного закрытия вкладки.
  useEffect(() => {
    if (!dirty) {
      return undefined;
    }
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [dirty]);

  const activeModalId = activeTab === 'rating' ? null : activeTab;
  const active: ModalContent | null = activeModalId
    ? draft[activeModalId]
    : null;
  // Если содержимое уже сохранено как единый HTML — берём его как есть,
  // иначе конвертируем структурные блоки, чтобы показать их в редакторе.
  // Незавершённый HTML из визуального редактора имеет приоритет: так
  // перерисовка блоков не сбрасывает курсор и не «нормализует» разметку.
  const derivedHtml = active
    ? active.blocks.length === 1 && active.blocks[0].type === 'html'
      ? active.blocks[0].html
      : blocksToHtml(active.blocks)
    : '';
  const activeHtml =
    activeModalId && visualDrafts[activeModalId] !== undefined
      ? visualDrafts[activeModalId]!
      : derivedHtml;

  const updateActive = (updater: (content: ModalContent) => ModalContent) => {
    if (!activeModalId) {
      return;
    }
    setDraft((current) => ({
      ...current,
      [activeModalId]: updater(current[activeModalId]),
    }));
    setDirty(true);
  };

  const updateMeta = (patch: Partial<ModalContent>) =>
    updateActive((content) => ({ ...content, ...patch }));

  const handleSave = async () => {
    if (saving) {
      return;
    }
    setSaving(true);

    // Переносим старые data URL в галерею сервера: иначе снимок остаётся
    // тяжёлым и приложение ВК долго скачивает его при каждом запуске.
    const migration = await migrateDataUrls(draft);
    const nextContent = migration.value as ContentMap;
    if (migration.replaced > 0) {
      setDraft(nextContent);
    }

    const result = await publishContent(nextContent, linkDraft, adminPassword);
    setSaving(false);

    if (result.ok) {
      const notes: string[] = [];
      if (migration.replaced > 0) {
        notes.push(`файлов перенесено в галерею сервера: ${migration.replaced}`);
      }
      if (migration.failed > 0) {
        notes.push(
          `не удалось загрузить: ${migration.failed} — они остались встроенными`,
        );
      }
      setStatus({
        kind: 'ok',
        text:
          'Содержимое опубликовано — изменения придут во все клиенты, включая приложение ВК.' +
          (notes.length > 0 ? ` ${notes.join('; ')}.` : ''),
      });
      setDirty(false);
      void detectStorage().then((info) => info && setStorage(info));
      return;
    }

    // Публикация не удалась (сервер недоступен, база лежит, неверный пароль —
    // неважно). Черновик всегда сохраняем в локальный кеш, чтобы многочасовые
    // правки не пропали. Если сервер вернётся, достаточно нажать «Сохранить».
    saveContent(draft);
    saveLinks(linkDraft);
    setDirty(false);
    setStatus({
      kind: 'error',
      text:
        `${result.error} Черновик сохранён в этом браузере: данные не потеряны, ` +
        'но на другие устройства и в приложение ВК пока не попали. ' +
        'Исправьте причину и нажмите «Сохранить» ещё раз.',
    });
  };

  const handleReset = async () => {
    if (
      !window.confirm(
        'Сбросить все правки и вернуть содержимое и ссылки, описанные в коде?',
      )
    ) {
      return;
    }
    const content = resetContent();
    const links = resetLinks();
    setDraft(clone(content));
    setLinkDraft(clone(links));
    setVisualDrafts({});
    setDirty(false);

    const result = await publishContent(content, links, adminPassword);
    setStatus(
      result.ok
        ? { kind: 'ok', text: 'Правки сброшены и опубликованы.' }
        : {
            kind: 'error',
            text: `Правки сброшены локально. ${result.error}`,
          },
    );
  };

  const handleExport = () => {
    const payload = { ...draft, links: linkDraft };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'schoolmenu-content.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = async (file: File) => {
    try {
      const text = await file.text();
      const raw = JSON.parse(text) as unknown;
      setDraft(normalizeContent(raw));
      const linksRaw =
        raw && typeof raw === 'object'
          ? (raw as { links?: unknown }).links
          : undefined;
      setLinkDraft(normalizeLinks(linksRaw));
      setVisualDrafts({});
      setDirty(true);
      setStatus({
        kind: 'ok',
        text: 'JSON загружен. Нажмите «Сохранить», чтобы применить.',
      });
    } catch {
      setStatus({
        kind: 'error',
        text: 'Не удалось прочитать JSON. Проверьте файл.',
      });
    }
  };

  const showPreviewPanel = showPreview && active !== null;

  // Подпись о хранилище: сразу видно, где лежат правки.
  const storageLabel = (() => {
    if (!storage) {
      return null;
    }
    if (storage.storage === 'postgres') {
      return 'PostgreSQL';
    }
    if (storage.dataMount === 'named') {
      return `файл · том ${storage.dataVolumeName ?? ''}`.trim();
    }
    if (storage.dataMount === 'bind') {
      return 'файл · папка хоста';
    }
    if (storage.dataMount === 'anonymous') {
      return 'файл · анонимный том';
    }
    return 'файл · без тома';
  })();

  // Предупреждение, если данные не переживут пересоздание контейнера.
  const storageWarning = (() => {
    if (!storage) {
      return null;
    }
    if (storage.storage === 'file' && storage.databaseConfigured) {
      return (
        'DATABASE_URL задан, но PostgreSQL недоступен — данные пишутся в файл. ' +
        'Проверьте, что база запущена и строка подключения верна.' +
        (storage.databaseError
          ? ` Ошибка подключения: ${storage.databaseError}`
          : '')
      );
    }
    if (storage.storage === 'file' && !storage.persistent) {
      return (
        'Данные сохраняются в файл без постоянного тома: после пересоздания ' +
        'контейнера правки пропадут. Запустите контейнер с ' +
        '-v schoolmenu-data:/app/data.'
      );
    }
    return null;
  })();

  return (
    <div className="admin">
      <header className="admin__header">
        <div>
          <h1 className="admin__title">Редактор содержимого</h1>
          {storageLabel ? (
            <span
              className={
                storage?.persistent
                  ? 'admin__storage admin__storage--ok'
                  : 'admin__storage admin__storage--danger'
              }
            >
              Хранилище: {storageLabel}
            </span>
          ) : null}
        </div>
        <a className="admin-btn" href={import.meta.env.BASE_URL}>
          ← В меню
        </a>
      </header>

      {storageWarning ? (
        <div className="admin__status admin__status--error">
          <span>{storageWarning}</span>
        </div>
      ) : null}

      <div className="admin__toolbar">
        <nav className="admin__tabs">
          {TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              className={
                tab === activeTab
                  ? 'admin__tab admin__tab--active'
                  : 'admin__tab'
              }
              onClick={() => setActiveTab(tab)}
            >
              {TAB_LABELS[tab]}
            </button>
          ))}
        </nav>

        {activeTab === 'rating' ? null : (
          <div className="admin__actions">
            <button
              type="button"
              className="admin-btn admin-btn--primary"
              onClick={() => void handleSave()}
              disabled={!dirty || saving}
            >
              {saving ? 'Публикуем…' : dirty ? 'Сохранить *' : 'Сохранить'}
            </button>
            <button
              type="button"
              className="admin-btn"
              onClick={() => void handleReset()}
            >
              Сбросить
            </button>
            <button type="button" className="admin-btn" onClick={handleExport}>
              Экспорт JSON
            </button>
            <label className="admin-btn">
              Импорт JSON
              <input
                type="file"
                accept="application/json,.json"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) {
                    void handleImport(file);
                  }
                }}
              />
            </label>
            <button
              type="button"
              className="admin-btn"
              onClick={() => setShowPreview((value) => !value)}
            >
              {showPreview ? 'Скрыть предпросмотр' : 'Показать предпросмотр'}
            </button>
          </div>
        )}
      </div>

      {status ? (
        <div className={`admin__status admin__status--${status.kind}`}>
          <span>{status.text}</span>
          <button
            type="button"
            className="admin__status-close"
            onClick={() => setStatus(null)}
            aria-label="Закрыть уведомление"
          >
            ✕
          </button>
        </div>
      ) : null}

      <div
        className={
          showPreviewPanel
            ? 'admin__layout'
            : 'admin__layout admin__layout--single'
        }
      >
        <main className="admin__editor">
          {activeTab === 'rating' ? (
            <RatingEditor adminPassword={adminPassword} />
          ) : activeModalId && active ? (
            <>
              <section className="admin-panel">
                <h2 className="admin-panel__title">Настройки окна</h2>
                <div className="admin-panel__grid">
                  <Field label="Заголовок окна">
                    <TextInput
                      value={active.modalTitle}
                      onChange={(modalTitle) => updateMeta({ modalTitle })}
                    />
                  </Field>
                  <Field label="Подпись кнопки закрытия">
                    <TextInput
                      value={active.closeLabel ?? ''}
                      onChange={(closeLabel) => updateMeta({ closeLabel })}
                      placeholder="Например: ↩ ВЕРНУТЬСЯ В МЕНЮ"
                    />
                  </Field>
                </div>
              </section>

              <section className="admin-panel">
                <div className="admin-panel__head">
                  <h2 className="admin-panel__title">Содержимое</h2>
                  <div className="admin-mode-switch">
                    <button
                      type="button"
                      className={
                        contentMode === 'visual'
                          ? 'admin-mode-switch__btn admin-mode-switch__btn--active'
                          : 'admin-mode-switch__btn'
                      }
                      onClick={() => setContentMode('visual')}
                    >
                      Визуальный редактор
                    </button>
                    <button
                      type="button"
                      className={
                        contentMode === 'blocks'
                          ? 'admin-mode-switch__btn admin-mode-switch__btn--active'
                          : 'admin-mode-switch__btn'
                      }
                      onClick={() => {
                        // Блоки уже синхронизированы с HTML, поэтому
                        // подсказку визуального редактора можно забыть:
                        // при возврате HTML соберётся из актуальных блоков.
                        if (activeModalId) {
                          setVisualDrafts((current) => {
                            if (!(activeModalId in current)) {
                              return current;
                            }
                            const next = { ...current };
                            delete next[activeModalId];
                            return next;
                          });
                        }
                        setContentMode('blocks');
                      }}
                    >
                      Блоки и разделы
                    </button>
                  </div>
                </div>

                {contentMode === 'visual' ? (
                  <RichTextEditor
                    value={activeHtml}
                    onChange={(html) => {
                      if (activeModalId) {
                        setVisualDrafts((current) => ({
                          ...current,
                          [activeModalId]: html,
                        }));
                      }
                      // Разбираем HTML обратно в блоки: блок «Разделы» с
                      // раскрывающимися списками и его настройки сохраняются.
                      updateActive((content) => ({
                        ...content,
                        blocks: htmlToBlocks(html),
                      }));
                    }}
                    placeholder={`Текст страницы «${active.modalTitle}»…`}
                  />
                ) : (
                  <>
                    <p className="admin-hint">
                      Блок «Разделы (вложенный список)» создаёт разделы и
                      подразделы: на странице они показываются скрывающимися
                      списками, которые раскрываются по клику.
                    </p>
                    <BlockEditor
                      blocks={active.blocks}
                      onChange={(blocks) =>
                        updateActive((content) => ({ ...content, blocks }))
                      }
                    />
                  </>
                )}
              </section>
            </>
          ) : null}
        </main>

        {showPreviewPanel && active ? (
          <aside className="admin__preview">
            <div className="admin__preview-head">
              <span>Предпросмотр</span>
              <span className="admin__preview-title">{active.modalTitle}</span>
            </div>
            <div className="admin__preview-body">
              <ModalBlocks blocks={active.blocks} />
              {activeModalId === 'info' ? <RatingTable /> : null}
              <div className="admin__preview-footer">
                <span className="admin__preview-close">
                  {active.closeLabel ?? 'Закрыть'}
                </span>
              </div>
            </div>
          </aside>
        ) : null}
      </div>
    </div>
  );
};

/**
 * Точка входа админки: сначала пароль, затем редактор.
 * Пароль проверяется на сервере (см. `password.ts`), хеш в клиентскую
 * сборку не попадает, сам пароль в коде не хранится.
 */
export const AdminEditor = () => {
  const [password, setPassword] = useState<string | null>(null);

  // Пароль нужен загрузке файлов: запоминаем его до монтирования редактора,
  // иначе первые запросы галереи уйдут без авторизации.
  const handleUnlock = (value: string) => {
    setUploadsPassword(value);
    setPassword(value);
  };

  return password ? (
    <EditorScreen adminPassword={password} />
  ) : (
    <AdminGate onUnlock={handleUnlock} />
  );
};

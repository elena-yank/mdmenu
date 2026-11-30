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
  EDITABLE_TILE_IDS,
  TILE_LABELS,
  normalizeLinks,
  resetLinks,
  saveLinks,
  useTileLinks,
} from '../data/linkStore';
import type { EditableTileId, TileLink, TileLinksMap } from '../data/linkStore';
import {
  detectStorage,
  ensurePublished,
  getStorageInfo,
  publishContent,
} from '../data/remoteContent';
import type { StorageInfo } from '../data/remoteContent';
import { blocksToHtml } from '../data/html';
import { ModalBlocks } from '../components/ModalBlocks';
import { RatingTable } from '../components/RatingTable';
import { AdminGate } from './AdminGate';
import { BlockEditor } from './BlockEditor';
import { RichTextEditor } from './RichTextEditor';
import { RatingEditor } from './RatingEditor';
import { Field, TextInput } from './AdminFields';

type EditorTab = EditableModalId | 'links' | 'rating';
type Status = { kind: 'ok' | 'error'; text: string };

const TABS: EditorTab[] = [...EDITABLE_MODAL_IDS, 'links', 'rating'];

const TAB_LABELS: Record<EditorTab, string> = {
  info: MODAL_LABELS.info,
  administration: MODAL_LABELS.administration,
  pridira: MODAL_LABELS.pridira,
  links: 'Ссылки плиток',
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
  // Для страницы «Информация» по умолчанию открыт визуальный редактор,
  // как в текстовом процессоре; можно переключиться на структурные блоки.
  const [infoMode, setInfoMode] = useState<'visual' | 'blocks'>('visual');

  // Сервер прислал новую версию (например, правки с другого устройства),
  // а несохранённых изменений нет — подхватываем её в черновик.
  useEffect(() => {
    if (!dirty) {
      setDraft(clone(published));
      setLinkDraft(clone(publishedLinks));
    }
  }, [published, publishedLinks, dirty]);

  // Первый вход в админку после появления серверного хранения: если на
  // сервере ещё пусто, публикуем правки, сохранённые в этом браузере.
  useEffect(() => {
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

  const activeModalId =
    activeTab === 'links' || activeTab === 'rating' ? null : activeTab;
  const active: ModalContent | null = activeModalId
    ? draft[activeModalId]
    : null;
  const isInfoTab = activeModalId === 'info';
  // Если содержимое уже сохранено как единый HTML — берём его как есть,
  // иначе конвертируем структурные блоки, чтобы показать их в редакторе.
  const infoHtml = active
    ? active.blocks.length === 1 && active.blocks[0].type === 'html'
      ? active.blocks[0].html
      : blocksToHtml(active.blocks)
    : '';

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

  const updateLink = (id: EditableTileId, patch: Partial<TileLink>) => {
    setLinkDraft((current) => ({
      ...current,
      [id]: { ...current[id], ...patch },
    }));
    setDirty(true);
  };

  const handleSave = async () => {
    if (saving) {
      return;
    }
    setSaving(true);
    const result = await publishContent(draft, linkDraft, adminPassword);
    setSaving(false);

    if (result.ok) {
      setStatus({
        kind: 'ok',
        text: 'Содержимое опубликовано — изменения придут во все клиенты, включая приложение ВК.',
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
    link.download = 'worldmenu-content.json';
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
        '-v vidget-data:/app/data.'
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
                  {isInfoTab ? (
                    <div className="admin-mode-switch">
                      <button
                        type="button"
                        className={
                          infoMode === 'visual'
                            ? 'admin-mode-switch__btn admin-mode-switch__btn--active'
                            : 'admin-mode-switch__btn'
                        }
                        onClick={() => setInfoMode('visual')}
                      >
                        Визуальный редактор
                      </button>
                      <button
                        type="button"
                        className={
                          infoMode === 'blocks'
                            ? 'admin-mode-switch__btn admin-mode-switch__btn--active'
                            : 'admin-mode-switch__btn'
                        }
                        onClick={() => setInfoMode('blocks')}
                      >
                        Блоки
                      </button>
                    </div>
                  ) : null}
                </div>

                {isInfoTab && infoMode === 'visual' ? (
                  <>
                    <RichTextEditor
                      value={infoHtml}
                      onChange={(html) =>
                        updateActive((content) => ({
                          ...content,
                          blocks: [{ type: 'html', html }],
                        }))
                      }
                      placeholder="Текст страницы «Информация»…"
                    />
                  </>
                ) : (
                  <BlockEditor
                    blocks={active.blocks}
                    onChange={(blocks) =>
                      updateActive((content) => ({ ...content, blocks }))
                    }
                  />
                )}
              </section>
            </>
          ) : (
            <section className="admin-panel">
              <h2 className="admin-panel__title">Ссылки плиток</h2>
              <p className="admin-hint">
                Ссылки применяются к плиткам меню сразу после сохранения. В
                виджете сообщества они обновятся после нажатия «Виджет» в шапке
                меню — VK хранит код виджета до следующего обновления.
              </p>
              <div className="admin-panel__grid">
                <Field label="«Распределение» — ссылка">
                  <TextInput
                    type="url"
                    value={linkDraft.distribution.url}
                    onChange={(url) => updateLink('distribution', { url })}
                    placeholder="https://vk.ru/topic..."
                  />
                </Field>
                <Field label="«Получить палочку» — id приложения">
                  <TextInput
                    type="number"
                    value={
                      linkDraft.stick.appId !== undefined
                        ? String(linkDraft.stick.appId)
                        : ''
                    }
                    onChange={(value) =>
                      updateLink('stick', {
                        appId: value ? Number(value) : undefined,
                      })
                    }
                    placeholder="54660044"
                  />
                </Field>
                <Field label="«Получить палочку» — запасная ссылка">
                  <TextInput
                    type="url"
                    value={linkDraft.stick.url}
                    onChange={(url) => updateLink('stick', { url })}
                    placeholder="https://vk.ru/app..."
                  />
                </Field>
              </div>

              <div className="admin-links-preview">
                {EDITABLE_TILE_IDS.map((id) => (
                  <div key={id} className="admin-link-card">
                    <span className="admin-link-card__title">
                      {TILE_LABELS[id]}
                    </span>
                    <span className="admin-link-card__url">
                      {linkDraft[id].url || '—'}
                    </span>
                    {linkDraft[id].appId !== undefined ? (
                      <span className="admin-link-card__meta">
                        app_id: {linkDraft[id].appId}
                      </span>
                    ) : null}
                  </div>
                ))}
              </div>
            </section>
          )}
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

  return password ? (
    <EditorScreen adminPassword={password} />
  ) : (
    <AdminGate onUnlock={setPassword} />
  );
};

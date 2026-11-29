import { useState } from 'react';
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
import { ModalBlocks } from '../components/ModalBlocks';
import { AdminGate } from './AdminGate';
import { BlockEditor } from './BlockEditor';
import { Field, TextInput } from './AdminFields';

type EditorTab = EditableModalId | 'links';
type Status = { kind: 'ok' | 'error'; text: string };

const TABS: EditorTab[] = [...EDITABLE_MODAL_IDS, 'links'];

const TAB_LABELS: Record<EditorTab, string> = {
  info: MODAL_LABELS.info,
  administration: MODAL_LABELS.administration,
  pridira: MODAL_LABELS.pridira,
  links: 'Ссылки плиток',
};

const clone = <T,>(value: T): T =>
  typeof structuredClone === 'function'
    ? structuredClone(value)
    : (JSON.parse(JSON.stringify(value)) as T);

const EditorScreen = () => {
  const published = useContent();
  const publishedLinks = useTileLinks();
  const [draft, setDraft] = useState<ContentMap>(() => clone(published));
  const [linkDraft, setLinkDraft] = useState<TileLinksMap>(() =>
    clone(publishedLinks),
  );
  const [activeTab, setActiveTab] = useState<EditorTab>('info');
  const [status, setStatus] = useState<Status | null>(null);
  const [dirty, setDirty] = useState(false);
  const [showPreview, setShowPreview] = useState(true);

  const activeModalId = activeTab === 'links' ? null : activeTab;
  const active: ModalContent | null = activeModalId
    ? draft[activeModalId]
    : null;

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

  const handleSave = () => {
    const contentResult = saveContent(draft);
    const linksResult = saveLinks(linkDraft);

    if (contentResult.ok && linksResult.ok) {
      setStatus({ kind: 'ok', text: 'Содержимое сохранено.' });
      setDirty(false);
    } else {
      setStatus({
        kind: 'error',
        text:
          contentResult.error ??
          linksResult.error ??
          'Не удалось сохранить изменения.',
      });
    }
  };

  const handleReset = () => {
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
    setStatus({ kind: 'ok', text: 'Правки сброшены.' });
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

  return (
    <div className="admin">
      <header className="admin__header">
        <div>
          <h1 className="admin__title">Редактор содержимого</h1>
          <p className="admin__subtitle">
            Окна «Информация», «Администрация», «Придира» и ссылки плиток.
            Правки сохраняются в этом браузере; для переноса используйте экспорт
            и импорт JSON.
          </p>
        </div>
        <a className="admin-btn" href={import.meta.env.BASE_URL}>
          ← В меню
        </a>
      </header>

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

        <div className="admin__actions">
          <button
            type="button"
            className="admin-btn admin-btn--primary"
            onClick={handleSave}
            disabled={!dirty}
          >
            {dirty ? 'Сохранить *' : 'Сохранить'}
          </button>
          <button type="button" className="admin-btn" onClick={handleReset}>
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
          {activeModalId && active ? (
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
                <h2 className="admin-panel__title">Блоки содержимого</h2>
                <BlockEditor
                  blocks={active.blocks}
                  onChange={(blocks) =>
                    updateActive((content) => ({ ...content, blocks }))
                  }
                />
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
 * Пароль проверяется по PBKDF2-хешу (см. `password.ts`), сам пароль в коде
 * не хранится.
 */
export const AdminEditor = () => {
  const [unlocked, setUnlocked] = useState(false);

  return unlocked ? (
    <EditorScreen />
  ) : (
    <AdminGate onUnlock={() => setUnlocked(true)} />
  );
};

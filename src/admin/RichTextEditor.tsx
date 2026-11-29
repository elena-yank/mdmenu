import { useCallback, useEffect, useRef } from 'react';
import type { ClipboardEvent, ReactNode } from 'react';
import { CONTENT_ASSETS } from '../data/assets';
import { escapeHtml, sanitizeHtml } from '../data/html';
import { readFileAsDataUrl } from './AdminFields';

interface RichTextEditorProps {
  /** HTML-содержимое. */
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  /** Минимальная высота области редактирования в пикселях. */
  minHeight?: number;
}

const FONT_SIZES = [12, 14, 16, 18, 20, 24, 28, 32];

/** Быстрые цвета текста: надёжнее системного color-picker в WebView. */
const TEXT_COLORS = [
  { value: '#111111', label: 'Чёрный' },
  { value: '#c0392b', label: 'Красный' },
  { value: '#2f6fed', label: 'Синий' },
  { value: '#2e7d32', label: 'Зелёный' },
  { value: '#8e44ad', label: 'Фиолетовый' },
  { value: '#b8860b', label: 'Золотой' },
  { value: '#7c8899', label: 'Серый' },
];

/**
 * Простой визуальный редактор без внешних зависимостей: сплошное поле,
 * в котором текст сразу размечен — жирный, курсив, ссылки, картинки и т.д.
 * Основан на `contentEditable` и `document.execCommand` (работает и в
 * WebView приложения ВК).
 */
export const RichTextEditor = ({
  value,
  onChange,
  placeholder,
  minHeight = 320,
}: RichTextEditorProps) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const lastValueRef = useRef<string | null>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  /** Читает HTML из поля и сообщает наружу. */
  const emitChange = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) {
      return;
    }
    const html = editor.innerHTML;
    lastValueRef.current = html;
    onChangeRef.current(html);
  }, []);

  // Синхронизируем внешнее значение с DOM. Если пользователь печатает,
  // DOM уже актуален — ничего не перезаписываем, чтобы не прыгал курсор.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) {
      return;
    }
    if (value === lastValueRef.current) {
      return;
    }
    editor.innerHTML = value;
    lastValueRef.current = value;
  }, [value]);

  const rememberSelection = useCallback(() => {
    const editor = editorRef.current;
    const selection = window.getSelection();
    if (!editor || !selection || selection.rangeCount === 0) {
      return;
    }
    const range = selection.getRangeAt(0);
    if (editor.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
    }
  }, []);

  useEffect(() => {
    document.addEventListener('selectionchange', rememberSelection);
    return () => {
      document.removeEventListener('selectionchange', rememberSelection);
    };
  }, [rememberSelection]);

  /** Возвращает фокус и выделение в поле перед выполнением команды. */
  const restoreSelection = () => {
    const editor = editorRef.current;
    if (!editor) {
      return;
    }
    editor.focus();
    const range = savedRangeRef.current;
    if (range) {
      const selection = window.getSelection();
      if (selection) {
        selection.removeAllRanges();
        selection.addRange(range);
      }
    }
  };

  const exec = (command: string, argument?: string) => {
    restoreSelection();
    document.execCommand('styleWithCSS', false, 'true');
    document.execCommand(command, false, argument);
    emitChange();
    rememberSelection();
  };

  const applyFontSize = (size: number) => {
    const editor = editorRef.current;
    if (!editor) {
      return;
    }
    restoreSelection();
    // styleWithCSS=false → браузер создаёт <font size="7">, который
    // затем заменяем на <span style="font-size: Npx">.
    document.execCommand('styleWithCSS', false, 'false');
    document.execCommand('fontSize', false, '7');
    editor.querySelectorAll('font[size="7"]').forEach((font) => {
      const span = document.createElement('span');
      span.style.fontSize = `${size}px`;
      while (font.firstChild) {
        span.appendChild(font.firstChild);
      }
      font.replaceWith(span);
    });
    emitChange();
    rememberSelection();
  };

  const insertImage = (src: string) => {
    if (!src) {
      return;
    }
    restoreSelection();
    document.execCommand(
      'insertHTML',
      false,
      `<img src="${escapeHtml(src)}" alt="">`,
    );
    emitChange();
    rememberSelection();
  };

  const insertLink = () => {
    const selected = window.getSelection()?.toString() ?? '';
    const url = window.prompt('Адрес ссылки', 'https://');
    if (!url) {
      return;
    }
    restoreSelection();
    if (selected.trim()) {
      document.execCommand('createLink', false, url);
      editorRef.current
        ?.querySelectorAll('a[href]')
        .forEach((link) => {
          link.setAttribute('target', '_blank');
          link.setAttribute('rel', 'noreferrer');
        });
      emitChange();
    } else {
      document.execCommand(
        'insertHTML',
        false,
        `<a href="${escapeHtml(url)}" target="_blank" rel="noreferrer">${escapeHtml(url)}</a>`,
      );
      emitChange();
    }
    rememberSelection();
  };

  const handlePaste = (event: ClipboardEvent<HTMLDivElement>) => {
    event.preventDefault();
    const html = event.clipboardData.getData('text/html');
    if (html) {
      document.execCommand('insertHTML', false, sanitizeHtml(html));
    } else {
      const text = event.clipboardData.getData('text/plain');
      document.execCommand('insertText', false, text);
    }
    emitChange();
  };

  const tool = (
    label: ReactNode,
    title: string,
    onClick: () => void,
    className = '',
  ) => (
    <button
      type="button"
      className={`admin-rte__btn ${className}`.trim()}
      title={title}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
    >
      {label}
    </button>
  );

  return (
    <div className="admin-rte">
      <div className="admin-rte__toolbar">
        <div className="admin-rte__group">
          {tool('↶', 'Отменить', () => exec('undo'))}
          {tool('↷', 'Повторить', () => exec('redo'))}
        </div>

        <div className="admin-rte__group">
          {tool('B', 'Жирный', () => exec('bold'), 'admin-rte__btn--bold')}
          {tool('I', 'Курсив', () => exec('italic'), 'admin-rte__btn--italic')}
          {tool(
            'U',
            'Подчёркнутый',
            () => exec('underline'),
            'admin-rte__btn--underline',
          )}
          {tool('S', 'Зачёркнутый', () => exec('strikeThrough'))}
        </div>

        <div className="admin-rte__group">
          {tool('H2', 'Заголовок', () => exec('formatBlock', 'h2'))}
          {tool('H3', 'Подзаголовок', () => exec('formatBlock', 'h3'))}
          {tool('¶', 'Обычный текст', () => exec('formatBlock', 'p'))}
        </div>

        <div className="admin-rte__group">
          {tool('• Список', 'Маркированный список', () =>
            exec('insertUnorderedList'),
          )}
          {tool('1. Список', 'Нумерованный список', () =>
            exec('insertOrderedList'),
          )}
        </div>

        <div className="admin-rte__group">
          {tool('🔗 Ссылка', 'Вставить ссылку', insertLink)}
          {tool('⛓ Убрать', 'Убрать ссылку', () => exec('unlink'))}
        </div>

        <div className="admin-rte__group">
          {tool(
            '←',
            'Выровнять по левому краю',
            () => exec('justifyLeft'),
          )}
          {tool('↔', 'Выровнять по центру', () => exec('justifyCenter'))}
          {tool(
            '→',
            'Выровнять по правому краю',
            () => exec('justifyRight'),
          )}
        </div>

        <div className="admin-rte__group">
          <label
            className="admin-rte__btn"
            title="Вставить картинку"
            onMouseDown={(event) => event.preventDefault()}
          >
            🖼 Картинка
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={async (event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) {
                  insertImage(await readFileAsDataUrl(file));
                }
              }}
            />
          </label>
          <button
            type="button"
            className="admin-rte__btn"
            title="Вставить картинку по ссылке"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              const url = window.prompt(
                'Адрес картинки',
                'https://',
              );
              if (url) {
                insertImage(url);
              }
            }}
          >
            URL картинки
          </button>
          <select
            className="admin-rte__select"
            title="Картинка из галереи"
            value=""
            onChange={(event) => insertImage(event.target.value)}
          >
            <option value="">Галерея…</option>
            {CONTENT_ASSETS.map((asset) => (
              <option key={asset.url} value={asset.url}>
                {asset.label}
              </option>
            ))}
          </select>
        </div>

        <div className="admin-rte__group">
          <span className="admin-rte__label">Цвет</span>
          {TEXT_COLORS.map((color) => (
            <button
              key={color.value}
              type="button"
              className="admin-rte__swatch"
              title={color.label}
              style={{ background: color.value }}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => exec('foreColor', color.value)}
            />
          ))}
          <select
            className="admin-rte__select"
            title="Размер шрифта"
            value=""
            onChange={(event) => {
              const size = Number(event.target.value);
              if (size) {
                applyFontSize(size);
              }
            }}
          >
            <option value="">Размер…</option>
            {FONT_SIZES.map((size) => (
              <option key={size} value={size}>
                {size} px
              </option>
            ))}
          </select>
          {tool('Очистить', 'Убрать форматирование', () =>
            exec('removeFormat'),
          )}
        </div>
      </div>

      <div
        ref={editorRef}
        className="admin-rte__area"
        style={{ minHeight }}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        data-placeholder={placeholder ?? 'Начните печатать текст…'}
        onInput={emitChange}
        onPaste={handlePaste}
        onBlur={() => {
          rememberSelection();
          emitChange();
        }}
        onKeyUp={rememberSelection}
        onMouseUp={rememberSelection}
      />
    </div>
  );
};

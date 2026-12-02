import { useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import type { BlockStyle } from '../data/menu';
import { CONTENT_ASSETS } from '../data/assets';
import { uploadFile, useUploads } from '../data/uploads';

/** Генерирует уникальный id для новых блоков, разделов и файлов. */
export const uid = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

export const Field = ({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) => (
  <div className="admin-field">
    <span className="admin-field__label">{label}</span>
    {children}
    {hint ? <span className="admin-field__hint">{hint}</span> : null}
  </div>
);

export const TextInput = ({
  value,
  onChange,
  placeholder,
  type = 'text',
  min,
  max,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: 'text' | 'url' | 'number' | 'date';
  min?: number;
  max?: number;
}) => (
  <input
    className="admin-input"
    type={type}
    value={value}
    min={min}
    max={max}
    placeholder={placeholder}
    onChange={(event: ChangeEvent<HTMLInputElement>) =>
      onChange(event.target.value)
    }
  />
);

export const TextArea = ({
  value,
  onChange,
  placeholder,
  rows = 3,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
}) => (
  <textarea
    className="admin-input admin-textarea"
    rows={rows}
    value={value}
    placeholder={placeholder}
    onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
      onChange(event.target.value)
    }
  />
);

export const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('read error'));
    reader.readAsDataURL(file);
  });

/**
 * Поле изображения: URL, загрузка файла на сервер или выбор из галереи.
 *
 * Загруженный файл сохраняется на сервере (`/api/uploads`) и в содержимом
 * остаётся только ссылка. Если сервер недоступен, файл временно
 * превращается в data URL, чтобы правки не пропали.
 */
export const ImageField = ({
  value,
  onChange,
  label = 'Изображение',
}: {
  value: string;
  onChange: (value: string) => void;
  label?: string;
}) => {
  const uploads = useUploads();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFile = async (file: File) => {
    setBusy(true);
    setError(null);
    const uploaded = await uploadFile(file);
    if (uploaded) {
      onChange(uploaded.url);
    } else {
      onChange(await readFileAsDataUrl(file));
      setError(
        'Сервер загрузок недоступен — картинка сохранена как data URL. ' +
          'Опубликуйте содержимое, когда сервер будет доступен.',
      );
    }
    setBusy(false);
  };

  return (
    <div className="admin-image-field">
      <span className="admin-field__label">{label}</span>
      <div className="admin-image-field__row">
        <div className="admin-image-field__preview">
          {value ? (
            <img src={value} alt="" />
          ) : (
            <span className="admin-image-field__empty">нет картинки</span>
          )}
        </div>
        <div className="admin-image-field__controls">
          <input
            className="admin-input"
            value={value}
            placeholder="URL картинки или ссылка из галереи"
            onChange={(event) => onChange(event.target.value)}
          />
          <div className="admin-image-field__buttons">
            <label className="admin-btn admin-btn--small">
              {busy ? 'Загружаем…' : 'Загрузить файл'}
              <input
                type="file"
                accept="image/*"
                hidden
                disabled={busy}
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) {
                    await handleFile(file);
                  }
                }}
              />
            </label>
            <select
              className="admin-select"
              value=""
              onChange={(event) => {
                if (event.target.value) {
                  onChange(event.target.value);
                }
              }}
            >
              <option value="">Галерея…</option>
              {uploads.length > 0 ? (
                <optgroup label="Загруженные на сервер">
                  {uploads.map((file) => (
                    <option key={file.id} value={file.url}>
                      {file.name}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              <optgroup label="Готовые картинки">
                {CONTENT_ASSETS.map((asset) => (
                  <option key={asset.url} value={asset.url}>
                    {asset.label}
                  </option>
                ))}
              </optgroup>
            </select>
            {value ? (
              <button
                type="button"
                className="admin-btn admin-btn--ghost admin-btn--small"
                onClick={() => onChange('')}
              >
                Очистить
              </button>
            ) : null}
          </div>
          {error ? (
            <span className="admin-field__hint admin-field__hint--error">{error}</span>
          ) : null}
        </div>
      </div>
    </div>
  );
};

const updateStyle = (
  current: BlockStyle | undefined,
  patch: Partial<BlockStyle>,
): BlockStyle | undefined => {
  const next: BlockStyle = { ...(current ?? {}), ...patch };
  (Object.keys(next) as (keyof BlockStyle)[]).forEach((key) => {
    const value = next[key];
    if (value === undefined || value === '') {
      delete next[key];
    }
  });
  return Object.keys(next).length > 0 ? next : undefined;
};

/** Настройки оформления блока: цвет, размер, выравнивание, отступы. */
export const StyleControls = ({
  style,
  onChange,
}: {
  style?: BlockStyle;
  onChange: (style: BlockStyle | undefined) => void;
}) => {
  const value = style ?? {};

  return (
    <details className="admin-style">
      <summary className="admin-style__summary">Оформление блока</summary>
      <div className="admin-style__grid">
        <Field label="Цвет текста">
          <input
            type="color"
            className="admin-color"
            value={value.color ?? '#000000'}
            onChange={(event) => onChange(updateStyle(style, { color: event.target.value }))}
          />
        </Field>
        <Field label="Цвет фона">
          <input
            type="color"
            className="admin-color"
            value={value.backgroundColor ?? '#ffffff'}
            onChange={(event) =>
              onChange(updateStyle(style, { backgroundColor: event.target.value }))
            }
          />
        </Field>
        <Field label="Размер шрифта, px">
          <input
            type="number"
            className="admin-input"
            min={8}
            max={72}
            value={value.fontSize ?? ''}
            placeholder="по умолчанию"
            onChange={(event) =>
              onChange(
                updateStyle(style, {
                  fontSize: event.target.value
                    ? Number(event.target.value)
                    : undefined,
                }),
              )
            }
          />
        </Field>
        <Field label="Выравнивание">
          <select
            className="admin-select"
            value={value.textAlign ?? ''}
            onChange={(event) =>
              onChange(
                updateStyle(style, {
                  textAlign: (event.target.value || undefined) as
                    | BlockStyle['textAlign']
                    | undefined,
                }),
              )
            }
          >
            <option value="">по умолчанию</option>
            <option value="left">слева</option>
            <option value="center">по центру</option>
            <option value="right">справа</option>
          </select>
        </Field>
        <Field label="Насыщенность">
          <select
            className="admin-select"
            value={value.fontWeight ?? ''}
            onChange={(event) =>
              onChange(
                updateStyle(style, {
                  fontWeight: (event.target.value || undefined) as
                    | BlockStyle['fontWeight']
                    | undefined,
                }),
              )
            }
          >
            <option value="">по умолчанию</option>
            <option value="normal">обычная</option>
            <option value="bold">жирная</option>
          </select>
        </Field>
        <Field label="Курсив">
          <select
            className="admin-select"
            value={value.fontStyle ?? ''}
            onChange={(event) =>
              onChange(
                updateStyle(style, {
                  fontStyle: (event.target.value || undefined) as
                    | BlockStyle['fontStyle']
                    | undefined,
                }),
              )
            }
          >
            <option value="">нет</option>
            <option value="italic">курсив</option>
          </select>
        </Field>
        <Field label="Внутренние отступы, px">
          <input
            type="number"
            className="admin-input"
            min={0}
            max={64}
            value={value.padding ?? ''}
            placeholder="по умолчанию"
            onChange={(event) =>
              onChange(
                updateStyle(style, {
                  padding: event.target.value
                    ? Number(event.target.value)
                    : undefined,
                }),
              )
            }
          />
        </Field>
        <Field label="Скругление углов, px">
          <input
            type="number"
            className="admin-input"
            min={0}
            max={64}
            value={value.borderRadius ?? ''}
            placeholder="по умолчанию"
            onChange={(event) =>
              onChange(
                updateStyle(style, {
                  borderRadius: event.target.value
                    ? Number(event.target.value)
                    : undefined,
                }),
              )
            }
          />
        </Field>
      </div>
      <button
        type="button"
        className="admin-btn admin-btn--ghost admin-btn--small"
        onClick={() => onChange(undefined)}
      >
        Сбросить оформление
      </button>
    </details>
  );
};

import type { Attachment } from '../data/menu';
import { uploadFile } from '../data/uploads';
import { readFileAsDataUrl, TextInput, uid } from './AdminFields';

export const createAttachment = (): Attachment => ({
  id: uid(),
  name: '',
  url: '',
});

/** Редактор списка прикреплённых файлов. */
export const AttachmentsEditor = ({
  items,
  onChange,
}: {
  items: Attachment[];
  onChange: (items: Attachment[]) => void;
}) => {
  const update = (index: number, patch: Partial<Attachment>) => {
    onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  return (
    <div className="admin-attachments">
      {items.map((file, index) => (
        <div key={file.id} className="admin-attachment">
          <div className="admin-attachment__row">
            <TextInput
              value={file.name}
              onChange={(value) => update(index, { name: value })}
              placeholder="Название файла"
            />
            <button
              type="button"
              className="admin-btn admin-btn--ghost admin-btn--small"
              onClick={() => onChange(items.filter((_, i) => i !== index))}
              title="Удалить файл"
            >
              ✕
            </button>
          </div>
          <div className="admin-attachment__row">
            <TextInput
              value={file.url}
              onChange={(value) => update(index, { url: value })}
              placeholder="URL файла или загрузите файл"
            />
            <label className="admin-btn admin-btn--small">
              Загрузить
              <input
                type="file"
                hidden
                onChange={async (event) => {
                  const picked = event.target.files?.[0];
                  event.target.value = '';
                  if (!picked) {
                    return;
                  }
                  // Файл кладём в хранилище сервера, в содержимом — ссылка.
                  const uploaded = await uploadFile(picked);
                  const url = uploaded?.url ?? (await readFileAsDataUrl(picked));
                  update(index, {
                    url,
                    name: file.name || picked.name,
                    size: picked.size,
                  });
                }}
              />
            </label>
          </div>
          {file.url ? (
            <a
              className="admin-attachment__link"
              href={file.url}
              download={file.name || undefined}
              target="_blank"
              rel="noreferrer"
            >
              Открыть прикреплённый файл
            </a>
          ) : null}
        </div>
      ))}
      <button
        type="button"
        className="admin-btn admin-btn--small"
        onClick={() => onChange([...items, createAttachment()])}
      >
        + Прикрепить файл
      </button>
    </div>
  );
};

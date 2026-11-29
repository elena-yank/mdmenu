import { useState } from 'react';
import type { FormEvent } from 'react';
import { isPasswordCheckSupported, verifyPassword } from './password';

/** Экран ввода пароля перед редактором. */
export const AdminGate = ({
  onUnlock,
}: {
  onUnlock: (password: string) => void;
}) => {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const supported = isPasswordCheckSupported();

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!password || checking) {
      return;
    }
    setChecking(true);
    setError(null);
    const ok = await verifyPassword(password);
    setChecking(false);
    if (ok) {
      // Пароль нужен и серверу: он проверяет его при публикации содержимого.
      onUnlock(password);
      setPassword('');
    } else {
      setError('Неверный пароль. Попробуйте ещё раз.');
    }
  };

  return (
    <div className="admin-gate">
      <form className="admin-gate__card" onSubmit={handleSubmit}>
        <h1 className="admin-gate__title">Редактор содержимого</h1>
        <p className="admin-gate__text">Введите пароль администратора</p>

        <input
          className="admin-input admin-gate__input"
          type="password"
          value={password}
          autoFocus
          autoComplete="current-password"
          placeholder="Пароль"
          onChange={(event) => setPassword(event.target.value)}
        />

        {!supported ? (
          <div className="admin-gate__warning">
            Проверка пароля требует защищённого соединения (HTTPS) или
            localhost.
          </div>
        ) : null}

        {error ? <div className="admin-gate__error">{error}</div> : null}

        <button
          type="submit"
          className="admin-btn admin-btn--primary admin-gate__submit"
          disabled={checking || !supported || !password}
        >
          {checking ? 'Проверяем…' : 'Войти'}
        </button>

        <a className="admin-gate__back" href={import.meta.env.BASE_URL}>
          ← Вернуться в меню
        </a>
      </form>
    </div>
  );
};

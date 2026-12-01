import { useEffect, useState } from 'react';
import {
  RATING_PERIOD_OPTIONS,
  normalizeWeights,
  useRating,
} from '../data/ratingStore';
import type { RatingPeriod, RatingWeights } from '../data/ratingStore';
import { computeRatingInBrowser } from '../data/ratingCompute';
import {
  checkRatingAccess,
  clearRatingToken,
  getRatingConfig,
  getRatingTokenStatus,
  publishRatingSnapshot,
  refreshRating,
  saveRatingGroupId,
  saveRatingSettings,
  saveRatingToken,
} from '../data/remoteContent';
import type {
  RatingCheckResult,
  RatingTokenKind,
  RatingTokenStatus,
} from '../data/remoteContent';
import { getLaunchParams, getUserAccessToken } from '../vkBridge';
import { Field, TextInput } from './AdminFields';

type Status = { kind: 'ok' | 'error'; text: string };

/** Человеческое описание типа токена для диагностики. */
const TOKEN_KIND_LABELS: Record<NonNullable<RatingTokenKind>, string> = {
  user: 'пользовательский — подходит',
  service: 'сервисный ключ приложения — подходит',
  community: 'ключ сообщества — не подходит для стены',
  invalid: 'недействительный или истёкший',
  'no-access': 'нет доступа к стене сообщества',
  unknown: 'не удалось определить',
};

/**
 * Похоже ли сообщение сервера на проблему с доступом к стене
 * (ключ сообщества, ошибка 27). Тогда рейтинг считаем в браузере.
 */
const isTokenAccessError = (message: string): boolean =>
  /wall\.get|group auth|ключ сообщества|community token|ошибка 27|не подходит для чтения стены/i.test(
    message,
  );

/**
 * Объясняет сетевые ошибки браузера. Прямой `fetch` к api.vk.com из
 * мини-приложения блокируется CORS, и в тексте остаётся только
 * «Failed to fetch» — без подсказки это выглядит как поломка приложения.
 */
const explainBrowserError = (message: string): string =>
  /failed to fetch|networkerror|load failed|network request failed/i.test(message)
    ? `${message}. Браузер заблокировал прямой запрос к VK API (CORS). ` +
      'Задайте сервисный ключ приложения на сервере — тогда рейтинг считается ' +
      'без участия браузера.'
    : message;

type WeightsDraft = Record<keyof RatingWeights, string>;

const toDraft = (weights: RatingWeights): WeightsDraft => ({
  like: String(weights.like),
  comment: String(weights.comment),
  poll: String(weights.poll),
  post: String(weights.post),
});

const fromDraft = (draft: WeightsDraft): RatingWeights =>
  normalizeWeights({
    like: draft.like,
    comment: draft.comment,
    poll: draft.poll,
    post: draft.post,
  });

const profileUrl = (userId: number): string => `https://vk.com/id${userId}`;

const formatDateTime = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const pad = (value: number): string => String(value).padStart(2, '0');

/** Дата для `<input type="date">` в локальном часовом поясе. */
const toInputDate = (date: Date): string =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** Начало текущего месяца — значение по умолчанию для своего периода. */
const defaultStartDate = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`;
};

const defaultEndDate = (): string => toInputDate(new Date());

/**
 * Страница «Настройки рейтинга» в админке.
 *
 * Здесь администратор:
 *  - пересчитывает рейтинг за нужный период кнопкой «Обновить виджет»;
 *  - задаёт, сколько баллов даёт каждая активность.
 */
export const RatingEditor = ({ adminPassword }: { adminPassword: string }) => {
  const published = useRating();
  const [draft, setDraft] = useState<WeightsDraft>(() =>
    toDraft(published.weights),
  );
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [periodOpen, setPeriodOpen] = useState(false);
  const [period, setPeriod] = useState<RatingPeriod>('week');
  const [customStart, setCustomStart] = useState<string>(defaultStartDate);
  const [customEnd, setCustomEnd] = useState<string>(defaultEndDate);
  const [status, setStatus] = useState<Status | null>(null);
  const [tokenStatus, setTokenStatus] = useState<RatingTokenStatus | null>(null);
  const [tokenBusy, setTokenBusy] = useState(false);
  const [tokenMessage, setTokenMessage] = useState<Status | null>(null);
  const [manualToken, setManualToken] = useState('');
  const [groupIdDraft, setGroupIdDraft] = useState('');
  const [checking, setChecking] = useState(false);
  const [checkAttempted, setCheckAttempted] = useState(false);
  const [checkResult, setCheckResult] = useState<RatingCheckResult | null>(null);

  /** Спрашивает сервер, видит ли он токен и отвечает ли VK API. */
  const runCheck = async (): Promise<RatingCheckResult | null> => {
    const result = await checkRatingAccess(adminPassword);
    setCheckResult(result);
    setCheckAttempted(true);
    return result;
  };

  // Сервер прислал новые настройки (например, с другого устройства),
  // а локальных правок нет — подхватываем их.
  useEffect(() => {
    if (!dirty) {
      setDraft(toDraft(published.weights));
    }
  }, [published.weights, dirty]);

  // Узнаём, есть ли у сервера токен для чтения статистики.
  useEffect(() => {
    let cancelled = false;
    void getRatingTokenStatus(adminPassword).then((next) => {
      if (!cancelled) {
        setTokenStatus(next);
      }
    });
    void getRatingConfig(adminPassword).then((config) => {
      if (!cancelled && config?.groupId) {
        setGroupIdDraft(String(config.groupId));
      }
    });
    void checkRatingAccess(adminPassword).then((result) => {
      if (!cancelled) {
        setCheckResult(result);
        setCheckAttempted(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [adminPassword]);

  const updateWeight = (key: keyof RatingWeights, value: string) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setDirty(true);
  };

  const handleSave = async () => {
    if (saving) {
      return;
    }
    setSaving(true);
    const result = await saveRatingSettings(fromDraft(draft), adminPassword);
    setSaving(false);

    if (result.ok) {
      setDirty(false);
      setStatus({ kind: 'ok', text: 'Настройки баллов сохранены.' });
      return;
    }
    setStatus({ kind: 'error', text: result.error });
  };

  /** Запрашивает пользовательский токен у VK Bridge и сохраняет на сервере. */
  const handleGetToken = async () => {
    if (tokenBusy) {
      return;
    }
    setTokenBusy(true);
    setTokenMessage(null);

    const launch = await getLaunchParams();
    const access = await getUserAccessToken('wall');
    if (!access.ok) {
      setTokenBusy(false);
      setTokenMessage({ kind: 'error', text: access.message });
      return;
    }

    const saved = await saveRatingToken(
      access.token,
      adminPassword,
      launch.groupId ?? undefined,
    );
    setTokenBusy(false);

    if (!saved.ok) {
      setTokenMessage({ kind: 'error', text: saved.error });
      return;
    }

    if (launch.groupId) {
      setGroupIdDraft(String(launch.groupId));
    }
    setTokenStatus({ configured: true, source: 'file' });
    setTokenMessage({
      kind: 'ok',
      text: 'Доступ к статистике получен. Теперь можно обновить рейтинг.',
    });
    void runCheck();
  };

  /** Сохраняет id сообщества, для которого считается рейтинг. */
  const handleSaveGroupId = async () => {
    const id = Number(groupIdDraft.replace(/\D+/g, ''));
    if (!Number.isInteger(id) || id <= 0) {
      setTokenMessage({
        kind: 'error',
        text: 'Укажите числовой id сообщества, например 243292810.',
      });
      return;
    }

    setTokenBusy(true);
    setTokenMessage(null);
    const result = await saveRatingGroupId(id, adminPassword);
    setTokenBusy(false);

    if (!result.ok) {
      setTokenMessage({ kind: 'error', text: result.error });
      return;
    }

    setGroupIdDraft(String(id));
    setTokenMessage({ kind: 'ok', text: `ID сообщества ${id} сохранён.` });
    void runCheck();
  };

  /** Сохраняет токен, вставленный вручную (сервисный или пользовательский). */
  const handleSaveManualToken = async () => {
    const token = manualToken.trim();
    if (tokenBusy || !token) {
      return;
    }
    setTokenBusy(true);
    setTokenMessage(null);

    const saved = await saveRatingToken(token, adminPassword);
    setTokenBusy(false);

    if (!saved.ok) {
      setTokenMessage({ kind: 'error', text: saved.error });
      return;
    }

    setManualToken('');
    setTokenStatus({ configured: true, source: 'file' });
    setTokenMessage({ kind: 'ok', text: 'Токен сохранён на сервере.' });
    void runCheck();
  };

  const handleClearToken = async () => {
    if (tokenBusy) {
      return;
    }
    setTokenBusy(true);
    setTokenMessage(null);

    const result = await clearRatingToken(adminPassword);
    if (!result.ok) {
      setTokenBusy(false);
      setTokenMessage({ kind: 'error', text: result.error });
      return;
    }

    const next = await getRatingTokenStatus(adminPassword);
    setTokenBusy(false);
    setTokenStatus(next);
    setTokenMessage({
      kind: 'ok',
      text: 'Сохранённый токен удалён. Если задан VK_RATING_TOKEN, сервер снова использует его.',
    });
    void runCheck();
  };

  /** Ручная проверка: видит ли сервер токен и отвечает ли VK API. */
  const handleCheckAccess = async () => {
    if (checking || tokenBusy) {
      return;
    }
    setChecking(true);
    const result = await runCheck();
    setChecking(false);

    if (!result) {
      setTokenMessage({
        kind: 'error',
        text: 'Не удалось проверить доступ: сервер не ответил.',
      });
      return;
    }

    setTokenMessage(
      result.error
        ? {
            kind: 'error',
            text: `Проверка доступа: ${result.error}${result.hint ?? ''}`,
          }
        : {
            kind: 'ok',
            text: 'Доступ к статистике работает — рейтинг можно обновлять.',
          },
    );
  };

  /**
   * Считает рейтинг прямо в браузере пользовательским токеном ВК.
   *
   * Это резервный путь для случая, когда на сервере сохранён ключ сообщества:
   * VK запрещает ему читать стену (ошибка 27). Токен живёт только в памяти
   * страницы, результат публикуется готовым снимком.
   */
  const refreshInBrowser = async (): Promise<boolean> => {
    const launch = await getLaunchParams();
    const draftId = Number(groupIdDraft.replace(/\D+/g, ''));
    const groupId =
      launch.groupId ??
      (Number.isInteger(draftId) && draftId > 0 ? draftId : 0);

    if (!groupId) {
      setStatus({
        kind: 'error',
        text:
          'Не удалось определить ID сообщества. Укажите его в поле выше, ' +
          'нажмите «Сохранить ID» и повторите.',
      });
      return false;
    }

    const access = await getUserAccessToken('wall');
    if (!access.ok) {
      setStatus({
        kind: 'error',
        text:
          `Не удалось получить доступ через ВКонтакте: ${access.message} ` +
          'Расчёт в браузере работает только внутри приложения ВК. ' +
          'В обычном браузере задайте сервисный ключ приложения.',
      });
      return false;
    }

    setStatus({
      kind: 'ok',
      text: 'Считаю рейтинг через ВКонтакте в этом браузере…',
    });

    try {
      const weights = fromDraft(draft);
      const snapshot = await computeRatingInBrowser({
        groupId,
        period,
        weights,
        custom:
          period === 'custom'
            ? { start: customStart, end: customEnd }
            : undefined,
        token: access.token,
        onProgress: (text) => setStatus({ kind: 'ok', text }),
      });

      const publishedResult = await publishRatingSnapshot(
        snapshot,
        weights,
        adminPassword,
      );
      if (!publishedResult.ok) {
        setStatus({ kind: 'error', text: publishedResult.error });
        return false;
      }

      setDirty(false);
      setPeriodOpen(false);
      setStatus({
        kind: 'ok',
        text:
          `Рейтинг рассчитан через ВКонтакте и опубликован ` +
          `(постов: ${snapshot.totalPosts ?? 0}, ` +
          `участников: ${snapshot.participants.length}).`,
      });
      return true;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'неизвестная ошибка';
      setStatus({
        kind: 'error',
        text: `Не удалось рассчитать рейтинг в браузере: ${explainBrowserError(message)}`,
      });
      return false;
    }
  };

  const handleRefresh = async () => {
    if (refreshing) {
      return;
    }

    if (period === 'custom') {
      if (!customStart || !customEnd) {
        setStatus({
          kind: 'error',
          text: 'Укажите даты начала и конца периода.',
        });
        return;
      }
      if (customEnd < customStart) {
        setStatus({
          kind: 'error',
          text: 'Дата конца периода раньше даты начала.',
        });
        return;
      }
    }

    setRefreshing(true);
    setStatus(null);

    const result = await refreshRating(
      period,
      fromDraft(draft),
      adminPassword,
      period === 'custom'
        ? { start: customStart, end: customEnd }
        : undefined,
    );

    if (result.ok) {
      setRefreshing(false);
      setDirty(false);
      setPeriodOpen(false);
      setStatus({
        kind: 'ok',
        text:
          'Рейтинг пересчитан и опубликован. Данные обновятся в меню, ' +
          'на сайте и в приложении ВКонтакте автоматически.',
      });
      return;
    }

    // Сервер не смог прочитать стену (ключ сообщества) — считаем в браузере
    // через ВКонтакте: это работает и с сохранённым ключом сообщества.
    if (isTokenAccessError(result.error)) {
      await refreshInBrowser();
      setRefreshing(false);
      return;
    }

    setRefreshing(false);
    setStatus({ kind: 'error', text: result.error });
  };

  const snapshot = published.snapshot;

  /** Токен есть и им действительно можно читать стену. */
  const tokenUsable =
    Boolean(tokenStatus?.configured) &&
    checkResult?.tokenKind !== 'community' &&
    checkResult?.tokenKind !== 'invalid' &&
    checkResult?.tokenKind !== 'no-access';

  const tokenLabel =
    tokenStatus === null
      ? 'Статус доступа не удалось получить (сервер недоступен).'
      : tokenStatus.configured
        ? checkResult?.tokenKind === 'community'
          ? 'Сохранён ключ сообщества — VK не разрешает ему читать стену. ' +
            'Нужен пользовательский токен или сервисный ключ.'
          : tokenStatus.source === 'env'
            ? 'Токен задан переменной окружения VK_RATING_TOKEN.'
            : 'Токен сохранён на сервере.'
        : 'Доступ к статистике не настроен.';

  return (
    <>
      <section className="admin-panel">
        <h2 className="admin-panel__title">Доступ к статистике ВКонтакте</h2>
        <p className="admin-hint">
          Ключ сообщества (community token) для рейтинга не подходит: VK не
          разрешает ему ни <code>wall.get</code>, ни <code>likes.getList</code>,
          ни <code>wall.getComments</code> (ошибка 27) — права ключа тут не
          помогают. Поэтому рейтинг читается токеном, у которого есть доступ к
          открытым данным сообщества.
        </p>
        <p className="admin-hint">
          Самый простой путь — <strong>сервисный ключ доступа приложения</strong>:
          он не требует запросов прав у пользователей, не истекает и читает
          стену, лайки и комментарии. Создайте его в{' '}
          <a
            href="https://dev.vk.com/ru/apps"
            target="_blank"
            rel="noopener noreferrer"
          >
            настройках приложения
          </a>{' '}
          («Сервисный ключ доступа») и вставьте ниже или задайте в
          <code>VK_RATING_TOKEN</code>. Пользовательский токен нужен только для
          опросов: <code>polls.getVoters</code> сервисный ключ не поддерживает.
        </p>
        <p className="admin-hint">
          Кнопка «Получить доступ через ВКонтакте» — резервный вариант: она
          запрашивает пользовательский токен и работает только внутри приложения
          ВК (шестерёнка в шапке меню).
        </p>

        <div className="admin-rating-token">
          <span
            className={
              tokenUsable
                ? 'admin-rating-token__state admin-rating-token__state--ok'
                : 'admin-rating-token__state'
            }
          >
            {tokenLabel}
          </span>
          <div className="admin-rating-token__actions">
            <button
              type="button"
              className="admin-btn admin-btn--primary"
              onClick={() => void handleGetToken()}
              disabled={tokenBusy}
            >
              {tokenBusy
                ? 'Запрашиваем…'
                : tokenStatus?.configured
                  ? 'Обновить доступ через ВКонтакте'
                  : 'Получить доступ через ВКонтакте'}
            </button>
            {tokenStatus?.source === 'file' ? (
              <button
                type="button"
                className="admin-btn admin-btn--ghost"
                onClick={() => void handleClearToken()}
                disabled={tokenBusy}
              >
                Удалить токен
              </button>
            ) : null}
          </div>
        </div>

        {tokenMessage ? (
          <div className={`admin__status admin__status--${tokenMessage.kind}`}>
            <span>{tokenMessage.text}</span>
            <button
              type="button"
              className="admin__status-close"
              onClick={() => setTokenMessage(null)}
              aria-label="Закрыть уведомление"
            >
              ✕
            </button>
          </div>
        ) : null}

        <details className="admin-rating-manual">
          <summary>Вставить токен вручную</summary>
          <p className="admin-hint">
            Подойдёт сервисный ключ доступа приложения (dev.vk.com →
            «Мои приложения» → приложение → «Настройки» → «Сервисный ключ
            доступа»). Он читает стену, лайки и комментарии без запросов прав у
            пользователей. Пользовательский токен с правом wall тоже подойдёт, а
            для участников опросов он обязателен. Ключ сообщества (community
            token) не подойдёт: VK возвращает ошибку 27 на wall.get при любых
            правах ключа — сервер отклонит его при сохранении.
          </p>
          <div className="admin-rating-manual__row">
            <TextInput
              value={manualToken}
              onChange={setManualToken}
              placeholder="vk1.a..."
            />
            <button
              type="button"
              className="admin-btn"
              onClick={() => void handleSaveManualToken()}
              disabled={tokenBusy || !manualToken.trim()}
            >
              Сохранить токен
            </button>
          </div>
        </details>

        <div className="admin-rating-group">
          <Field label="ID сообщества для рейтинга">
            <TextInput
              value={groupIdDraft}
              onChange={setGroupIdDraft}
              placeholder="243292810"
            />
          </Field>
          <button
            type="button"
            className="admin-btn"
            onClick={() => void handleSaveGroupId()}
            disabled={tokenBusy || !groupIdDraft.trim()}
          >
            Сохранить ID
          </button>
        </div>
        <p className="admin-hint">
          Число из адреса сообщества: vk.com/club243292810 → 243292810.
          Сохраняется на сервере и важнее переменной VK_RATING_GROUP_ID.
        </p>

        <div className="admin-rating-check">
          <button
            type="button"
            className="admin-btn"
            onClick={() => void handleCheckAccess()}
            disabled={checking || tokenBusy}
          >
            {checking ? 'Проверяем…' : 'Проверить доступ'}
          </button>
          {checkResult ? (
            <ul className="admin-rating-check__list">
              <li>
                Токен на сервере:{' '}
                {checkResult.tokenConfigured
                  ? checkResult.tokenSource === 'env'
                    ? 'да (VK_RATING_TOKEN)'
                    : 'да (сохранён в админке)'
                  : 'нет'}
              </li>
              <li>
                ID сообщества:{' '}
                {checkResult.groupId
                  ? `${checkResult.groupId} (${
                      checkResult.groupIdSource === 'env'
                        ? 'VK_RATING_GROUP_ID'
                        : 'сохранён в админке'
                    })`
                  : 'не задан'}
              </li>
              <li>Сообщество: {checkResult.groupName ?? '—'}</li>
              <li>
                Постов на стене:{' '}
                {checkResult.wallCount === null ? '—' : checkResult.wallCount}
              </li>
              {checkResult.tokenKind ? (
                <li>Тип токена: {TOKEN_KIND_LABELS[checkResult.tokenKind]}</li>
              ) : null}
              {checkResult.error ? (
                <li className="admin-rating-check__error">
                  Ошибка: {checkResult.error}
                </li>
              ) : null}
              {checkResult.hint ? (
                <li className="admin-rating-check__error">
                  Что делать: {checkResult.hint.trim()}
                </li>
              ) : null}
            </ul>
          ) : checkAttempted ? (
            <p className="admin-hint">
              Сервер не ответил на запрос проверки — возможно, он недоступен
              или запущена старая сборка без этого эндпоинта.
            </p>
          ) : null}
        </div>
      </section>

      <section className="admin-panel">
        <h2 className="admin-panel__title">Обновление рейтинга</h2>
        <p className="admin-hint">
          Кнопка пересчитывает рейтинг по активности участников сообщества за
          выбранный период и публикует результат. После подтверждения данные
          обновятся в меню, на сайте и в приложении ВКонтакте. Если на сервере
          задан рабочий токен (сервисный ключ приложения или пользовательский),
          расчёт идёт на сервере. Если токена нет, приложение попробует
          посчитать рейтинг в браузере через VK Bridge — это работает только
          внутри ВК и требует подтверждения доступа.
        </p>

        <div className="admin-rating-refresh">
          <button
            type="button"
            className="admin-btn admin-btn--primary"
            onClick={() => setPeriodOpen((value) => !value)}
            disabled={refreshing}
          >
            {refreshing ? 'Обновляем…' : 'Обновить виджет'}
          </button>
          {snapshot ? (
            <span className="admin-rating-refresh__meta">
              Последнее обновление: {formatDateTime(snapshot.updatedAt)} ·{' '}
              {snapshot.periodLabel} · участников: {snapshot.participants.length}
            </span>
          ) : (
            <span className="admin-rating-refresh__meta">
              Рейтинг ещё не рассчитывался.
            </span>
          )}
        </div>

        {periodOpen ? (
          <div className="admin-rating-period">
            <span className="admin-field__label">Период расчёта</span>
            <div className="admin-rating-period__options">
              {RATING_PERIOD_OPTIONS.map((option) => (
                <label
                  key={option.id}
                  className={
                    period === option.id
                      ? 'admin-rating-period__option admin-rating-period__option--active'
                      : 'admin-rating-period__option'
                  }
                >
                  <input
                    type="radio"
                    name="rating-period"
                    value={option.id}
                    checked={period === option.id}
                    onChange={() => setPeriod(option.id)}
                  />
                  {option.label}
                </label>
              ))}
            </div>

            {period === 'custom' ? (
              <div className="admin-rating-dates">
                <Field label="Дата начала">
                  <TextInput
                    type="date"
                    value={customStart}
                    onChange={setCustomStart}
                  />
                </Field>
                <Field label="Дата конца">
                  <TextInput
                    type="date"
                    value={customEnd}
                    onChange={setCustomEnd}
                  />
                </Field>
              </div>
            ) : null}

            <div className="admin-rating-period__actions">
              <button
                type="button"
                className="admin-btn admin-btn--primary"
                onClick={() => void handleRefresh()}
                disabled={refreshing}
              >
                {refreshing ? 'Считаем…' : 'Подтвердить обновление'}
              </button>
              <button
                type="button"
                className="admin-btn admin-btn--ghost"
                onClick={() => setPeriodOpen(false)}
                disabled={refreshing}
              >
                Отмена
              </button>
            </div>
            <p className="admin-hint">
              Пересчёт может занять до минуты: посты, лайки, комментарии и
              опросы читаются через VK API последовательно. Надёжнее задать
              сервисный ключ приложения на сервере — тогда расчёт не зависит от
              того, где открыта админка, и не требует подтверждений в ВК.
            </p>
          </div>
        ) : null}

        {snapshot?.warnings && snapshot.warnings.length > 0 ? (
          <details className="admin-rating-warnings">
            <summary>
              Часть данных получить не удалось ({snapshot.warnings.length})
            </summary>
            <ul>
              {snapshot.warnings.map((warning, index) => (
                <li key={index}>{warning}</li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      <section className="admin-panel">
        <h2 className="admin-panel__title">Баллы за активность</h2>
        <p className="admin-hint">
          Сколько баллов получает участник за каждое действие. Изменения
          применяются при следующем обновлении рейтинга.
        </p>
        <div className="admin-panel__grid">
          <Field label="Баллов за лайк у поста">
            <TextInput
              type="number"
              min={0}
              value={draft.like}
              onChange={(value) => updateWeight('like', value)}
              placeholder="1"
            />
          </Field>
          <Field label="Баллов за комментарий под постом">
            <TextInput
              type="number"
              min={0}
              value={draft.comment}
              onChange={(value) => updateWeight('comment', value)}
              placeholder="2"
            />
          </Field>
          <Field label="Баллов за участие в опросе">
            <TextInput
              type="number"
              min={0}
              value={draft.poll}
              onChange={(value) => updateWeight('poll', value)}
              placeholder="3"
            />
          </Field>
          <Field label="Баллов автору опубликованного поста">
            <TextInput
              type="number"
              min={0}
              value={draft.post}
              onChange={(value) => updateWeight('post', value)}
              placeholder="5"
            />
          </Field>
        </div>

        <div className="admin-rating-save">
          <button
            type="button"
            className="admin-btn admin-btn--primary"
            onClick={() => void handleSave()}
            disabled={!dirty || saving}
          >
            {saving ? 'Сохраняем…' : dirty ? 'Сохранить настройки *' : 'Сохранить настройки'}
          </button>
          <span className="admin-hint">
            Баллы можно сохранить отдельно или сразу вместе с обновлением
            рейтинга.
          </span>
        </div>
      </section>

      <section className="admin-panel">
        <h2 className="admin-panel__title">Текущий рейтинг</h2>
        {snapshot && snapshot.participants.length > 0 ? (
          <div className="admin-rating-table-wrap">
            <table className="admin-rating-table">
              <thead>
                <tr>
                  <th>Участники</th>
                  <th>Место</th>
                  <th title="Лайки под постами сообщества">❤️</th>
                  <th title="Комментарии под постами сообщества">💬</th>
                  <th>Баллы</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.participants.slice(0, 10).map((participant) => (
                  <tr key={participant.userId}>
                    <td>
                      <a
                        className="admin-rating-table__link"
                        href={profileUrl(participant.userId)}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Открыть страницу ВКонтакте"
                      >
                        {participant.name}
                      </a>
                    </td>
                    <td>{participant.place}</td>
                    <td>{participant.likes}</td>
                    <td>{participant.comments}</td>
                    <td>{participant.points}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {snapshot.participants.length > 10 ? (
              <p className="admin-hint">
                Показаны первые 10 из {snapshot.participants.length} участников.
              </p>
            ) : null}
          </div>
        ) : (
          <p className="admin-hint">
            Нажмите «Обновить виджет», чтобы рассчитать рейтинг.
          </p>
        )}
      </section>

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
    </>
  );
};

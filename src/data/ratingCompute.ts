/**
 * Расчёт рейтинга прямо в браузере (внутри приложения ВКонтакте).
 *
 * Зачем это нужно: ключ сообщества (community token) VK принципиально не
 * пускает к `wall.get`, `likes.getList`, `wall.getComments` и
 * `polls.getVoters` — ошибка 27 «method is unavailable with group auth».
 * Права ключа тут не помогают, это ограничение VK.
 *
 * Поэтому рейтинг можно посчитать на клиенте пользовательским токеном,
 * который VK выдаёт текущему администратору через VK Bridge. Токен живёт
 * только в памяти этой страницы: он не сохраняется на сервере и не попадает
 * в публичное API. Результат — готовый снимок — публикуется на сервер.
 *
 * Алгоритм повторяет серверный (`server/index.mjs`), чтобы цифры совпадали.
 */
import { getUserAccessToken } from '../vkBridge';
import type {
  RatingDateRange,
  RatingParticipant,
  RatingPeriod,
  RatingSnapshot,
  RatingWeights,
} from './ratingStore';

/** Адрес и версия VK API для клиентских вызовов. */
const VK_API_URL = 'https://api.vk.com/method';
const VK_API_VERSION = '5.199';
/** Максимум постов, которые просматриваются за один пересчёт. */
const MAX_POSTS = 100;
/** Пауза между вызовами: VK разрешает ~20 запросов/с. */
const CALL_INTERVAL_MS = 65;
/** Москва — UTC+3 круглый год. */
const MOSCOW_OFFSET_MS = 3 * 60 * 60 * 1000;

const PERIOD_LABELS: Record<RatingPeriod, string> = {
  week: 'за текущую неделю',
  '2weeks': 'за последние 2 недели',
  '3weeks': 'за последние 3 недели',
  month: 'за текущий месяц',
  custom: 'за выбранный период',
};

interface VkPoll {
  id: number;
  owner_id?: number;
  created?: number;
}

interface VkAttachment {
  type?: string;
  poll?: VkPoll;
}

interface VkPost {
  id: number;
  from_id: number;
  date: number;
  attachments?: VkAttachment[];
}

interface VkListResponse<T> {
  count?: number;
  items?: T[];
}

/** Ошибка VK API с кодом — чтобы показать понятный текст. */
class VkApiError extends Error {
  code: number;

  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

/** Ограничитель частоты запросов: не больше ~15 в секунду. */
let lastCallAt = 0;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Вызов метода VK API с повтором при лимите запросов (коды 6 и 10). */
const callVk = async <T>(
  token: string,
  method: string,
  params: Record<string, string | number>,
  attempt = 0,
): Promise<T> => {
  const pause = CALL_INTERVAL_MS - (Date.now() - lastCallAt);
  if (pause > 0) {
    await wait(pause);
  }
  lastCallAt = Date.now();

  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    body.set(key, String(value));
  }
  body.set('access_token', token);
  body.set('v', VK_API_VERSION);

  const response = await fetch(`${VK_API_URL}/${method}`, {
    method: 'POST',
    body,
  });
  const payload = (await response.json()) as {
    response?: T;
    error?: { error_code?: number; error_msg?: string };
  };

  if (payload.error) {
    const code = Number(payload.error.error_code) || 0;
    if ((code === 6 || code === 10) && attempt < 3) {
      await wait(600 * (attempt + 1));
      return callVk<T>(token, method, params, attempt + 1);
    }
    throw new VkApiError(
      code,
      payload.error.error_msg ?? `${method}: ошибка VK API`,
    );
  }

  return payload.response as T;
};

/** «2026-11-01» → «01.11.2026». */
const formatMoscowDate = (value: string): string => {
  const match = String(value ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}.${match[2]}.${match[1]}` : String(value ?? '');
};

/** Разбирает `YYYY-MM-DD` как полночь по Москве (в UTC-мс). */
const parseMoscowDate = (value: string): number | null => {
  const match = String(value ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    return null;
  }
  const utc = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );
  return Number.isNaN(utc) ? null : utc - MOSCOW_OFFSET_MS;
};

/**
 * Границы периода в московском времени (Unix-секунды), как на сервере:
 * неделя считается с понедельника, месяц — с 1-го числа.
 */
export const getPeriodRange = (
  period: RatingPeriod,
  custom?: RatingDateRange,
): { since: number; until: number } => {
  if (period === 'custom') {
    const startUtc = parseMoscowDate(custom?.start ?? '');
    const endUtc = parseMoscowDate(custom?.end ?? '');
    if (startUtc === null || endUtc === null) {
      throw new Error(
        'Укажите корректные даты начала и конца периода (формат ГГГГ-ММ-ДД).',
      );
    }
    if (endUtc < startUtc) {
      throw new Error('Дата конца периода раньше даты начала.');
    }
    return {
      since: Math.floor(startUtc / 1000),
      // Конец дня включаем целиком.
      until: Math.floor((endUtc + 24 * 60 * 60 * 1000) / 1000) - 1,
    };
  }

  const now = new Date();
  const nowMoscow = new Date(now.getTime() + MOSCOW_OFFSET_MS);
  const year = nowMoscow.getUTCFullYear();
  const month = nowMoscow.getUTCMonth();
  const day = nowMoscow.getUTCDate();
  const weekday = nowMoscow.getUTCDay();
  const daysFromMonday = (weekday + 6) % 7;

  let startMoscowUtc: number;
  if (period === 'month') {
    startMoscowUtc = Date.UTC(year, month, 1);
  } else {
    const weeksBack = period === '2weeks' ? 1 : period === '3weeks' ? 2 : 0;
    startMoscowUtc = Date.UTC(
      year,
      month,
      day - daysFromMonday - weeksBack * 7,
    );
  }

  return {
    since: Math.floor((startMoscowUtc - MOSCOW_OFFSET_MS) / 1000),
    until: Math.floor(now.getTime() / 1000),
  };
};

/** Посты сообщества, опубликованные не раньше `since`. */
const fetchPosts = async (
  token: string,
  groupId: number,
  since: number,
): Promise<VkPost[]> => {
  const posts: VkPost[] = [];
  const count = 100;
  let offset = 0;
  let total = Infinity;

  while (offset < total && posts.length < MAX_POSTS) {
    const response = await callVk<VkListResponse<VkPost>>(token, 'wall.get', {
      owner_id: -groupId,
      count,
      offset,
      filter: 'all',
    });
    total = Number(response?.count) || 0;
    const items = Array.isArray(response?.items) ? response.items : [];
    if (items.length === 0) {
      break;
    }

    let reachedOlder = false;
    for (const post of items) {
      if (Number(post.date) < since) {
        reachedOlder = true;
        continue;
      }
      posts.push(post);
      if (posts.length >= MAX_POSTS) {
        break;
      }
    }

    if (reachedOlder) {
      break;
    }
    offset += count;
    if (offset >= total) {
      break;
    }
  }

  return posts;
};

/** Пользователи, поставившие лайк посту. */
const fetchPostLikes = async (
  token: string,
  groupId: number,
  postId: number,
): Promise<number[]> => {
  const users: number[] = [];
  const count = 1000;
  let offset = 0;
  let total = Infinity;

  while (offset < total) {
    const response = await callVk<VkListResponse<number>>(token, 'likes.getList', {
      type: 'post',
      owner_id: -groupId,
      item_id: postId,
      count,
      offset,
    });
    total = Number(response?.count) || 0;
    const items = Array.isArray(response?.items) ? response.items : [];
    users.push(...items.map(Number));
    if (items.length === 0) {
      break;
    }
    offset += count;
    if (offset >= total) {
      break;
    }
  }

  return users;
};

/** Авторы комментариев под постом, написанных не раньше `since`. */
const fetchPostComments = async (
  token: string,
  groupId: number,
  postId: number,
  since: number,
): Promise<number[]> => {
  const authors: number[] = [];
  const count = 100;
  let offset = 0;
  let total = Infinity;

  while (offset < total) {
    const response = await callVk<VkListResponse<{ date: number; from_id: number }>>(
      token,
      'wall.getComments',
      {
        owner_id: -groupId,
        post_id: postId,
        count,
        offset,
        sort: 'asc',
        need_likes: 0,
      },
    );
    total = Number(response?.count) || 0;
    const items = Array.isArray(response?.items) ? response.items : [];
    for (const comment of items) {
      if (Number(comment.date) >= since && Number(comment.from_id) > 0) {
        authors.push(Number(comment.from_id));
      }
    }
    if (items.length === 0) {
      break;
    }
    offset += count;
    if (offset >= total) {
      break;
    }
  }

  return authors;
};

/** Участники опроса, прикреплённого к посту. */
const fetchPollVoters = async (
  token: string,
  groupId: number,
  poll: VkPoll,
): Promise<number[]> => {
  const voters: number[] = [];
  const count = 1000;
  let offset = 0;
  let total = Infinity;

  while (offset < total) {
    const response = await callVk<
      VkListResponse<{ id: number }> | Record<string, VkListResponse<{ id: number }>>
    >(token, 'polls.getVoters', {
      owner_id: Number(poll.owner_id) || -groupId,
      poll_id: poll.id,
      count,
      offset,
      fields: 'photo_100',
    });

    // Ответ бывает двух видов: { count, items } или объект по answer_id.
    const items = Array.isArray((response as VkListResponse<{ id: number }>)?.items)
      ? (response as VkListResponse<{ id: number }>).items ?? []
      : Object.values(response ?? {}).flatMap((answer) =>
          Array.isArray(answer?.items) ? answer.items : [],
        );

    total =
      Number((response as VkListResponse<{ id: number }>)?.count) || items.length;
    for (const voter of items) {
      if (voter && Number(voter.id) > 0) {
        voters.push(Number(voter.id));
      }
    }
    if (items.length === 0) {
      break;
    }
    offset += count;
    if (offset >= total) {
      break;
    }
  }

  return voters;
};

/** Имена и аватары участников: users.get пачками по 1000. */
const fetchUsers = async (
  token: string,
  ids: number[],
): Promise<Map<number, { name: string; photo: string | null }>> => {
  const result = new Map<number, { name: string; photo: string | null }>();
  const unique = [...new Set(ids)].filter((id) => id > 0);

  for (let index = 0; index < unique.length; index += 1000) {
    const chunk = unique.slice(index, index + 1000);
    const response = await callVk<
      Array<{ id: number; first_name?: string; last_name?: string; photo_100?: string }>
    >(token, 'users.get', {
      user_ids: chunk.join(','),
      fields: 'photo_100',
    });

    for (const user of Array.isArray(response) ? response : []) {
      const name = [user.first_name, user.last_name]
        .filter((part) => part && part !== 'DELETED')
        .join(' ')
        .trim();
      result.set(Number(user.id), {
        name: name || `Пользователь #${user.id}`,
        photo: typeof user.photo_100 === 'string' ? user.photo_100 : null,
      });
    }
  }

  return result;
};

export interface BrowserRatingOptions {
  /** id сообщества без минуса. */
  groupId: number;
  period: RatingPeriod;
  weights: RatingWeights;
  /** Даты для периода `custom`. */
  custom?: RatingDateRange;
  /** Готовый пользовательский токен (если уже получен). */
  token?: string;
  /** Текстовый прогресс: «читаю лайки, 3 из 12 постов». */
  onProgress?: (text: string) => void;
}

/**
 * Считает рейтинг в браузере и возвращает готовый снимок для публикации.
 * Токен нужен пользовательский: с ключом сообщества VK вернёт ошибку 27.
 */
export const computeRatingInBrowser = async ({
  groupId,
  period,
  weights,
  custom,
  token: presetToken,
  onProgress,
}: BrowserRatingOptions): Promise<RatingSnapshot> => {
  let token = presetToken ?? '';
  if (!token) {
    const access = await getUserAccessToken('wall');
    if (!access.ok) {
      throw new Error(access.message);
    }
    token = access.token;
  }

  const { since, until } = getPeriodRange(period, custom);

  onProgress?.('Читаю посты сообщества…');
  const posts = await fetchPosts(token, groupId, since);

  const likesByUser = new Map<number, number>();
  const commentsByUser = new Map<number, number>();
  const pollsByUser = new Map<number, number>();
  const postsByUser = new Map<number, number>();
  const warnings: string[] = [];
  const warn = (message: string) => {
    if (!warnings.includes(message)) {
      warnings.push(message);
    }
  };
  const bump = (map: Map<number, number>, userId: number, amount = 1) => {
    if (!userId || userId <= 0) {
      return;
    }
    map.set(userId, (map.get(userId) ?? 0) + amount);
  };

  for (let index = 0; index < posts.length; index += 1) {
    const post = posts[index];
    onProgress?.(`Читаю лайки и комментарии: пост ${index + 1} из ${posts.length}…`);

    const authorId = Number(post.from_id);
    if (authorId > 0) {
      bump(postsByUser, authorId);
    }

    try {
      const likers = await fetchPostLikes(token, groupId, post.id);
      for (const userId of likers) {
        bump(likesByUser, Number(userId));
      }
    } catch (error) {
      warn(
        `Не удалось получить лайки поста ${post.id}: ${
          error instanceof Error ? error.message : 'неизвестная ошибка'
        }`,
      );
    }

    try {
      const authors = await fetchPostComments(token, groupId, post.id, since);
      for (const userId of authors) {
        bump(commentsByUser, userId);
      }
    } catch (error) {
      warn(
        `Не удалось получить комментарии поста ${post.id}: ${
          error instanceof Error ? error.message : 'неизвестная ошибка'
        }`,
      );
    }

    const attachments = Array.isArray(post.attachments) ? post.attachments : [];
    for (const attachment of attachments) {
      const poll = attachment?.type === 'poll' ? attachment.poll : null;
      if (!poll) {
        continue;
      }
      if (Number(poll.created) && Number(poll.created) < since) {
        continue;
      }
      try {
        const voters = await fetchPollVoters(token, groupId, poll);
        for (const userId of voters) {
          bump(pollsByUser, userId);
        }
      } catch (error) {
        warn(
          `Не удалось получить опрос ${poll.id}: ${
            error instanceof Error ? error.message : 'неизвестная ошибка'
          }`,
        );
      }
    }
  }

  const userIds = new Set<number>([
    ...likesByUser.keys(),
    ...commentsByUser.keys(),
    ...pollsByUser.keys(),
    ...postsByUser.keys(),
  ]);

  let profiles = new Map<number, { name: string; photo: string | null }>();
  if (userIds.size > 0) {
    onProgress?.('Загружаю имена участников…');
    try {
      profiles = await fetchUsers(token, [...userIds]);
    } catch (error) {
      warn(
        `Не удалось получить имена участников: ${
          error instanceof Error ? error.message : 'неизвестная ошибка'
        }`,
      );
    }
  }

  const participants: RatingParticipant[] = [...userIds]
    .map((userId) => {
      const likes = likesByUser.get(userId) ?? 0;
      const comments = commentsByUser.get(userId) ?? 0;
      const polls = pollsByUser.get(userId) ?? 0;
      const postsCount = postsByUser.get(userId) ?? 0;
      const points =
        likes * weights.like +
        comments * weights.comment +
        polls * weights.poll +
        postsCount * weights.post;
      const profile = profiles.get(userId);
      return {
        userId,
        name: profile?.name ?? `Пользователь #${userId}`,
        photo: profile?.photo ?? null,
        place: 0,
        likes,
        comments,
        polls,
        posts: postsCount,
        points: Math.round(points * 100) / 100,
      };
    })
    .filter((participant) => participant.points > 0)
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.likes + b.comments - (a.likes + a.comments) ||
        a.name.localeCompare(b.name, 'ru'),
    );

  participants.forEach((participant, index) => {
    participant.place = index + 1;
  });

  return {
    period,
    periodLabel:
      period === 'custom' && custom
        ? `с ${formatMoscowDate(custom.start)} по ${formatMoscowDate(custom.end)}`
        : PERIOD_LABELS[period],
    periodStart: new Date(since * 1000).toISOString(),
    periodEnd: new Date(until * 1000).toISOString(),
    updatedAt: new Date().toISOString(),
    participants,
    warnings,
    totalPosts: posts.length,
  };
};

import { useRating } from '../data/ratingStore';
import type { RatingParticipant } from '../data/ratingStore';
import { useCurrentUser } from '../data/userStore';
import { openVkLink } from '../vkBridge';

/** Строка, которую рисует таблица (место может быть неизвестно). */
interface RatingRow {
  userId: number;
  name: string;
  photo?: string | null;
  place: number | null;
  likes: number;
  comments: number;
  points: number;
}

const formatPoints = (points: number): string => {
  if (Number.isInteger(points)) {
    return String(points);
  }
  return points.toFixed(2).replace(/\.?0+$/, '');
};

/** «Рейтинг на 21:57 30.11.2026!» */
const formatRatingTitle = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return 'Рейтинг';
  }
  const time = date.toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const day = date.toLocaleDateString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  return `Рейтинг на ${time} ${day}!`;
};

const profileUrl = (userId: number): string => `https://vk.com/id${userId}`;

/**
 * Кружок с аватаркой участника.
 *
 * Если VK не отдал фото (закрытый профиль, удалённая страница), показываем
 * кружок с первой буквой имени — строка не «съезжает» по высоте.
 */
const RatingAvatar = ({
  name,
  photo,
}: {
  name: string;
  photo?: string | null;
}) => {
  if (photo) {
    return (
      <img
        className="rating__avatar"
        src={photo}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
      />
    );
  }

  const initial = name.trim().charAt(0).toUpperCase() || '?';

  return (
    <span className="rating__avatar rating__avatar--empty" aria-hidden="true">
      {initial}
    </span>
  );
};

/** Имя участника — ссылка на его страницу ВКонтакте. */
const ProfileLink = ({ userId, name }: { userId: number; name: string }) => {
  const url = profileUrl(userId);

  return (
    <a
      className="rating__link"
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      title="Открыть страницу ВКонтакте"
      onClick={(event) => {
        // Внутри VK ссылку открывает встроенный браузер — так же, как в меню.
        event.preventDefault();
        openVkLink(url);
      }}
    >
      {name}
    </a>
  );
};

const toRow = (participant: RatingParticipant): RatingRow => ({
  userId: participant.userId,
  name: participant.name,
  photo: participant.photo ?? null,
  place: participant.place,
  likes: participant.likes,
  comments: participant.comments,
  points: participant.points,
});

const RatingRowView = ({
  row,
  highlight,
}: {
  row: RatingRow;
  highlight?: boolean;
}) => (
  <tr className={highlight ? 'rating__row rating__row--me' : 'rating__row'}>
    <td className="rating__name">
      <div className="rating__user">
        <RatingAvatar name={row.name} photo={row.photo} />
        <ProfileLink userId={row.userId} name={row.name} />
      </div>
    </td>
    <td className="rating__place">{row.place ?? '—'}</td>
    <td className="rating__count">{row.likes}</td>
    <td className="rating__count">{row.comments}</td>
    <td className="rating__points">{formatPoints(row.points)}</td>
  </tr>
);

/**
 * Сколько участников попадает в топ перед строкой текущего пользователя.
 * Топ-4 + отдельная пятая строка «я» — всего пять строк в таблице.
 */
const TOP_SIZE = 4;

/**
 * Таблица рейтинга внизу страницы «Информация».
 *
 * Показывает топ-4 участников и отдельной пятой строкой — текущего
 * пользователя. Даже если он входит в топ-4, его строка дублируется: так
 * видно свои показатели независимо от места (в том числе 100-го).
 */
export const RatingTable = () => {
  const { snapshot } = useRating();
  const user = useCurrentUser();

  if (!snapshot) {
    return (
      <section className="rating" aria-label="Рейтинг участников">
        <h3 className="rating__title">Рейтинг</h3>
        <p className="rating__empty">Рейтинг пока не рассчитан.</p>
      </section>
    );
  }

  const top = snapshot.participants.slice(0, TOP_SIZE).map(toRow);
  const own = user
    ? snapshot.participants.find((participant) => participant.userId === user.id)
    : undefined;

  const ownName =
    own?.name ?? [user?.first_name, user?.last_name].filter(Boolean).join(' ');

  const ownRow: RatingRow | null = user
    ? {
        userId: user.id,
        name: ownName || 'Вы',
        photo: own?.photo ?? user.photo_100 ?? null,
        place: own?.place ?? null,
        likes: own?.likes ?? 0,
        comments: own?.comments ?? 0,
        points: own?.points ?? 0,
      }
    : null;

  return (
    <section className="rating" aria-label="Рейтинг участников">
      <h3 className="rating__title">{formatRatingTitle(snapshot.updatedAt)}</h3>
      <p className="rating__subtitle">Период: {snapshot.periodLabel}</p>

      {top.length === 0 && !ownRow ? (
        <p className="rating__empty">Пока нет данных за этот период.</p>
      ) : (
        <div className="rating__table-wrap">
          <table className="rating__table">
            <thead>
              <tr>
                <th className="rating__name">Участники</th>
                <th className="rating__place">Место</th>
                <th className="rating__count" title="Лайки под постами сообщества">
                  ❤️
                </th>
                <th
                  className="rating__count"
                  title="Комментарии под постами на стене сообщества"
                >
                  💬
                </th>
                <th className="rating__points">Баллы</th>
              </tr>
            </thead>
            <tbody>
              {top.map((row) => (
                <RatingRowView key={`top-${row.userId}`} row={row} />
              ))}
              {ownRow ? <RatingRowView key="me" row={ownRow} highlight /> : null}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};

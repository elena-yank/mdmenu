/**
 * Горизонтальная прокрутка таблиц на тач-экранах внутри вертикально
 * прокручиваемого окна.
 *
 * Проблема. Когда горизонтально прокручиваемый блок (обёртка широкой таблицы)
 * вложен в вертикально прокручиваемое окно, браузер после первых пикселей
 * жеста выбирает одну ось и «неидеально» горизонтальный свайп отдаёт
 * вертикальной прокрутке окна. Из-за этого таблица прокручивается не с
 * каждого касания. Жёсткое `touch-action: pan-x` лечит это, но тогда по
 * таблице вообще нельзя прокрутить страницу вертикально.
 *
 * Решение — компромисс: ось жеста определяем сами.
 *  - вертикальный свайп отдаём браузеру (страница прокручивается нативно,
 *    с инерцией и «резинкой»);
 *  - горизонтальный свайп тянем обёртку вручную и добавляем инерцию.
 *
 * В паре с этим на обёртках стоит `touch-action: pan-y`: браузер сам
 * прокручивает только по вертикали, а горизонталь оставляет нам, поэтому
 * нативная и ручная прокрутки не конфликтуют.
 */

/** Обёртки таблиц, для которых включаем такой режим. */
const WRAPPER_SELECTOR = [
  '.modal-html__table-wrap',
  '.modal-section__texttable-wrap',
  '.rating__table-wrap',
].join(', ');

/** Порог (px), чтобы случайное дрожание пальца не путало ось. */
const DEAD_ZONE = 6;

/** Затухание инерции за кадр. */
const FRICTION = 0.94;

/** Ниже этой скорости (px/кадр) инерцию останавливаем. */
const MIN_VELOCITY = 0.4;

/**
 * Включает определение оси жеста для обёрток таблиц.
 * Возвращает функцию отключения (для `useEffect`).
 */
export const enableTableTouchScroll = (): (() => void) => {
  let active: HTMLElement | null = null;
  let startX = 0;
  let startY = 0;
  let startLeft = 0;
  let lastX = 0;
  let lastTime = 0;
  /** Скорость пальца в px/мс (положительная — вправо). */
  let velocity = 0;
  let axis: 'none' | 'x' | 'y' = 'none';
  let frame = 0;

  const stopInertia = () => {
    if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
  };

  const runInertia = () => {
    if (!active) {
      frame = 0;
      return;
    }
    velocity *= FRICTION;
    if (Math.abs(velocity) < MIN_VELOCITY) {
      frame = 0;
      return;
    }
    const max = active.scrollWidth - active.clientWidth;
    const next = Math.max(0, Math.min(max, active.scrollLeft - velocity));
    if (next === active.scrollLeft) {
      frame = 0;
      return;
    }
    active.scrollLeft = next;
    frame = requestAnimationFrame(runInertia);
  };

  const onStart = (event: TouchEvent) => {
    stopInertia();
    axis = 'none';
    velocity = 0;

    if (event.touches.length !== 1) {
      active = null;
      return;
    }

    const target = event.target as Element | null;
    const wrap =
      (target?.closest?.(WRAPPER_SELECTOR) as HTMLElement | null) ?? null;

    // Режим нужен только если таблица реально шире обёртки.
    if (!wrap || wrap.scrollWidth <= wrap.clientWidth + 1) {
      active = null;
      return;
    }

    active = wrap;
    startX = lastX = event.touches[0].clientX;
    startY = event.touches[0].clientY;
    startLeft = wrap.scrollLeft;
    lastTime = event.timeStamp || performance.now();
  };

  const onMove = (event: TouchEvent) => {
    if (!active || event.touches.length !== 1) {
      return;
    }

    const x = event.touches[0].clientX;
    const y = event.touches[0].clientY;
    const dx = x - startX;
    const dy = y - startY;

    if (axis === 'none') {
      if (Math.abs(dx) < DEAD_ZONE && Math.abs(dy) < DEAD_ZONE) {
        return;
      }
      axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
    }

    // Вертикаль не трогаем — её прокручивает браузер.
    if (axis !== 'x') {
      return;
    }

    if (event.cancelable) {
      event.preventDefault();
    }

    const now = event.timeStamp || performance.now();
    const dt = now - lastTime;
    if (dt > 0) {
      velocity = (x - lastX) / dt;
    }
    lastX = x;
    lastTime = now;

    active.scrollLeft = startLeft - dx;
  };

  const onEnd = () => {
    // Дорисовываем инерцию только для горизонтального свайпа.
    if (active && axis === 'x' && Math.abs(velocity) > 0.05) {
      velocity *= 16; // px/мс → px/кадр (~16 мс)
      stopInertia();
      frame = requestAnimationFrame(runInertia);
    }
    active = null;
    axis = 'none';
  };

  document.addEventListener('touchstart', onStart, { passive: true });
  document.addEventListener('touchmove', onMove, { passive: false });
  document.addEventListener('touchend', onEnd, { passive: true });
  document.addEventListener('touchcancel', onEnd, { passive: true });

  return () => {
    stopInertia();
    document.removeEventListener('touchstart', onStart);
    document.removeEventListener('touchmove', onMove);
    document.removeEventListener('touchend', onEnd);
    document.removeEventListener('touchcancel', onEnd);
  };
};

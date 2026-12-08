import { useEffect, useRef, useState } from 'react';
import { Panel, PanelHeader, PanelHeaderButton, Snackbar } from '@vkontakte/vkui';
import { Icon24Add, Icon24Done, Icon24Settings } from '@vkontakte/icons';
import { InfoModal } from './components/InfoModal';
import { Tile } from './components/Tile';
import { MENU_ITEMS, isModalItem } from './data/menu';
import type { MenuItem } from './data/menu';
import { isEditableTileId, useTileLinks } from './data/linkStore';
import {
  getLaunchParams,
  getSectionFromVk,
  installCommunityWidget,
  isVkEmbedded,
  openVkApp,
  openVkLink,
  subscribeNavigation,
  updateCommunityWidget,
} from './vkBridge';
import {
  DEFAULT_WIDGET_TYPE,
  getSectionFromLocation,
  getSectionFromUrl,
  getTargetFromLocation,
  normalizeSectionId,
} from './widget';
import { AdminEditor } from './admin/AdminEditor';
import { enableTableTouchScroll } from './touchScroll';

interface Toast {
  success: boolean;
  text: string;
}

/** id разделов, которые открываются модальными окнами. */
const MODAL_IDS = new Set(MENU_ITEMS.filter(isModalItem).map((item) => item.id));

/**
 * Запись истории переходов по внутренним ссылкам. Нужна для кнопки «назад»:
 * возвращает пользователя туда, откуда он перешёл, вместе с якорем и
 * позицией прокрутки.
 */
interface NavEntry {
  section: string;
  anchor: string | null;
  scrollTop: number | null;
}

/**
 * Возвращает контейнер прокрутки активного модального окна.
 *
 * VKUI меняет внутреннюю разметку от версии к версии, поэтому ищем
 * прокручиваемый предок от видимого блока содержимого `.modal-body`, а не
 * опираемся на служебные классы. Нужно, чтобы запомнить и вернуть позицию
 * прокрутки при возврате по кнопке «назад».
 */
const getActiveScrollContainer = (): HTMLElement | null => {
  const bodies = Array.from(
    document.querySelectorAll<HTMLElement>('.modal-body'),
  );
  const body = bodies.find((element) => {
    const rect = element.getBoundingClientRect();
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      rect.bottom > 0 &&
      rect.top < window.innerHeight
    );
  });
  let node: HTMLElement | null = body?.parentElement ?? null;
  while (node) {
    const overflowY = window.getComputedStyle(node).overflowY;
    if (/(auto|scroll)/.test(overflowY)) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
};

/**
 * Роли в сообществе, которым показываем вход в админку.
 * Приходят от клиента ВКонтакте в параметре запуска `vk_viewer_group_role`.
 */
const ADMIN_GROUP_ROLES = new Set(['admin', 'editor', 'moder']);

/**
 * Админка содержимого открывается по адресу `<base>/admin/content/edit`
 * (в опубликованной версии — `/mdmenu/admin/content/edit`).
 */
const ADMIN_CONTENT_SUFFIX = '/admin/content/edit';

const isAdminContentRoute = (): boolean =>
  window.location.pathname.replace(/\/+$/, '').endsWith(ADMIN_CONTENT_SUFFIX);

export const App = () => {
  const [activeModal, setActiveModal] = useState<string | null>(null);
  /**
   * Якорь блока, который нужно раскрыть в открытом окне (часть ссылки
   * после «/», например `#lists/news-january`).
   */
  const [activeAnchor, setActiveAnchor] = useState<string | null>(null);
  /**
   * История переходов по внутренним ссылкам. Верхняя запись — место, куда
   * вернёт кнопка «назад».
   */
  const [navHistory, setNavHistory] = useState<NavEntry[]>([]);
  /** Текущее положение в окне: раздел и раскрытый якорь. */
  const locationRef = useRef<{ section: string; anchor: string | null } | null>(
    null,
  );
  /** Позиция прокрутки, которую нужно вернуть после перехода «назад». */
  const pendingScrollRef = useRef<number | null>(null);
  /**
   * Ключ модального дерева. Изменение значения полностью размонтирует и
   * заново создаёт `ModalRoot`. Нужен для мобильных клиентов VK: при
   * скрытии WebView VKUI не успевает доиграть анимацию закрытия окна, и
   * «закрывающаяся» страница остаётся в разметке поверх следующей,
   * перехватывая касания (нет скролла и не работают кнопки).
   */
  const [modalKey, setModalKey] = useState(0);
  const [installing, setInstalling] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  /**
   * Можно ли показать ссылку на админку. Показываем её администраторам,
   * редакторам и модераторам сообщества: пароль всё равно спрашивается
   * на самой странице редактора.
   */
  const [canOpenAdmin, setCanOpenAdmin] = useState(false);
  const tileLinks = useTileLinks();
  /**
   * Сброс навигационного состояния при закрытии окна. Заполняется внутри
   * эффекта, чтобы убрать раздел из адреса и не открывать его снова после
   * возврата в приложение.
   */
  const closeModalRef = useRef<(section: string | null) => void>(() => {});
  /**
   * Открытие раздела по внутренней ссылке из текста (например, из окна
   * «Информация»). Заполняется внутри эффекта, чтобы обновлять адрес и
   * служебные переменные навигации так же, как при обычном переходе.
   *
   * `record` включает запись текущего места в историю переходов: при
   * возврате «назад» запись не создаём, чтобы история не зацикливалась.
   */
  const navigateRef = useRef<
    (section: string, anchor?: string, record?: boolean) => void
  >(() => {});

  // На тач-экранах сами определяем ось жеста для широких таблиц: вертикальный
  // свайп отдаём странице, горизонтальный — таблице. Иначе либо таблица
  // прокручивается не с каждого касания, либо по ней нельзя прокрутить окно.
  useEffect(() => enableTableTouchScroll(), []);

  // Виджет сообщества ведёт на vk.com/app<id>_-<group>#<раздел> — VK передаёт
  // фрагмент в параметре запуска `hash`, по нему сразу открываем нужное окно.
  useEffect(() => {
    const isKnownSection = (value: string | null): value is string =>
      Boolean(value) && MODAL_IDS.has(value as string);

    const timers: number[] = [];
    const later = (delay: number, callback: () => void) => {
      timers.push(window.setTimeout(callback, delay));
    };

    /**
     * Ключ, под которым запоминаем последний показанный раздел. Нужен, чтобы
     * отличить устаревшие параметры запуска от свежего адреса: VK может
     * переиспользовать WebView и отдавать `hash` предыдущего запуска.
     */
    const LAST_SECTION_KEY = 'schoolmenu:last-section';

    /**
     * Убирает раздел из фрагмента адреса, не вызывая `hashchange`.
     * Параметры запуска VK (если они лежат во фрагменте) сохраняются —
     * удаляется только ключ `hash`/сам раздел.
     */
    const clearSectionFromUrl = (section: string) => {
      try {
        const url = new URL(window.location.href);
        const rawHash = url.hash.replace(/^#/, '');
        if (!rawHash) {
          return;
        }

        if (rawHash.includes('=') || rawHash.includes('&')) {
          const params = new URLSearchParams(rawHash);
          if (params.get('hash') === section) {
            params.delete('hash');
          }
          url.hash = params.toString();
        } else if (normalizeSectionId(rawHash) === section) {
          url.hash = '';
        }

        window.history.replaceState(null, '', url.toString());
      } catch {
        // Адрес менять не обязательно — достаточно внутреннего состояния.
      }
    };

    const readLastSection = (): string | null => {
      try {
        const value = window.sessionStorage.getItem(LAST_SECTION_KEY);
        return value && MODAL_IDS.has(value) ? value : null;
      } catch {
        return null;
      }
    };

    /**
     * Показывает раздел и запоминает его как последний.
     *
     * `keepHistory` сохраняет историю внутренних переходов. Переходы извне
     * (параметры запуска, адрес страницы, фрагмент VK) сбрасывают её, чтобы
     * кнопка «назад» не возвращала к устаревшему месту.
     */
    const showSection = (
      section: string | null,
      anchor?: string,
      keepHistory = false,
    ) => {
      if (!keepHistory) {
        setNavHistory((history) => (history.length === 0 ? history : []));
        pendingScrollRef.current = null;
      }
      setActiveModal(section);
      setActiveAnchor(section ? anchor ?? null : null);
      if (!section) {
        return;
      }
      try {
        window.sessionStorage.setItem(LAST_SECTION_KEY, section);
      } catch {
        // sessionStorage может быть недоступен — обойдёмся без него.
      }
    };

    /**
     * Был ли обработан уход приложения в фон. После него модальное дерево
     * нужно пересоздать, чтобы избавиться от незавершённых переходов VKUI.
     */
    let hiddenHandled = false;

    /** Раздел, уже применённый из параметра запуска `hash`. */
    let appliedLaunchSection: string | null = null;
    /** Раздел из последнего события `VKWebAppChangeFragment`. */
    let fragmentSection: string | null = null;
    /** Пришло ли событие VK с новым фрагментом после последнего закрытия. */
    let fragmentSeen = false;
    /** Раздел, уже применённый из адреса страницы. */
    let locationSection: string | null = null;
    /**
     * Раздел, который был открыт перед последним закрытием. Нужен как база
     * для сравнения: событие VK или адрес могут обновить «последний раздел»
     * раньше, чем мы проверим параметры запуска.
     */
    let sectionBeforeHide: string | null = null;
    /**
     * Раздел, который пользователь закрыл кнопкой. Пока не придёт новый
     * сигнал (фрагмент или hashchange), не открываем его повторно — иначе
     * окно «возвращается» само.
     */
    let closedSection: string | null = null;
    /** Окно закрыто пользователем: параметры запуска пока не применяем. */
    let closedByUser = false;

    /** Достаёт известный раздел из адреса страницы. */
    const readLocationSection = (): string | null => {
      const section = normalizeSectionId(getSectionFromLocation());
      return isKnownSection(section) ? section : null;
    };

    /** Якорь блока из адреса страницы (часть после «/» в разделе). */
    const readLocationAnchor = (): string | undefined => {
      const target = getTargetFromLocation();
      return isKnownSection(target.section) ? target.anchor : undefined;
    };

    /**
     * Открывает раздел из адреса страницы.
     *
     * Повторно тот же раздел не применяется (если не `force`): иначе
     * отложенные проверки после запуска возвращали бы пользователя к разделу
     * из ссылки, даже если он уже открыл другое окно вручную.
     */
    const applyLocationSection = (force = false): string | null => {
      const section = readLocationSection();
      if (!section) {
        return null;
      }
      if (section === closedSection) {
        return null;
      }
      closedSection = null;
      if (!force && section === locationSection) {
        // Раздел тот же, но якорь блока мог измениться.
        setActiveAnchor(readLocationAnchor() ?? null);
        return section;
      }
      locationSection = section;
      showSection(section, readLocationAnchor());
      return section;
    };

    /**
     * Открывает раздел из параметра запуска VK (`hash`).
     *
     * Пока WebView не перезагружен, `VKWebAppGetLaunchParams` может вернуть
     * `hash` первого запуска. Повторно тот же раздел не применяем, иначе он
     * перекрывает раздел, выбранный в виджете: открыли «Информацию», закрыли,
     * нажали «Новости», а приложение снова показало «Информацию».
     *
     * `allowSame` разрешает повторное применение того же раздела — нужен,
     * когда адрес страницы не содержит фрагмент и раздел известен только
     * из параметров запуска.
     *
     * `previous` — раздел, показанный в прошлый раз. Если параметр запуска
     * совпадает с ним, а адрес уже указывает на другой раздел, считаем
     * параметр устаревшим и не перекрываем актуальный выбор.
     */
    const applyLaunchSection = (
      allowSame = false,
      previous: string | null = readLastSection(),
    ) => {
      void getSectionFromVk().then((raw) => {
        const section = normalizeSectionId(raw);
        if (!isKnownSection(section)) {
          return;
        }
        // Пока пользователь не выбрал новый раздел (фрагмент/hashchange),
        // параметры запуска не применяем: после закрытия они могут вернуть
        // то же или предыдущее окно.
        if (closedByUser) {
          return;
        }
        // Окно, закрытое пользователем, не открываем снова.
        if (section === closedSection) {
          return;
        }
        closedSection = null;
        // Свежий фрагмент от клиента VK важнее параметров запуска: они могут
        // относиться к предыдущему запуску WebView.
        if (fragmentSeen && section !== appliedLaunchSection) {
          return;
        }
        const location = readLocationSection();
        if (location && section !== location && section === previous) {
          return;
        }
        if (!allowSame && section === appliedLaunchSection) {
          return;
        }
        appliedLaunchSection = section;
        showSection(section);
      });
    };

    /** Применяет раздел из фрагмента, который прислал клиент VK. */
    const applyFragmentSection = (raw: string | null) => {
      const section = normalizeSectionId(raw);
      const known = isKnownSection(section) ? section : null;
      // Клиент VK явно сообщил новый фрагмент — это новый выбор пользователя,
      // даже если раздел совпадает с ранее закрытым. Пустой фрагмент (меню)
      // не должен снова разрешать параметры запуска.
      closedSection = null;
      if (known) {
        closedByUser = false;
      }
      fragmentSection = known;
      fragmentSeen = true;
      showSection(known);
    };

    /**
     * Закрытие окна пользователем: убираем раздел из адреса и запоминаем его
     * как закрытый, чтобы восстановление WebView не открыло окно повторно.
     */
    closeModalRef.current = (section) => {
      if (section) {
        closedSection = section;
        closedByUser = true;
        appliedLaunchSection = section;
        clearSectionFromUrl(section);
        try {
          window.sessionStorage.removeItem(LAST_SECTION_KEY);
        } catch {
          // sessionStorage может быть недоступен.
        }
      }
      fragmentSection = null;
      fragmentSeen = false;
      locationSection = null;
      sectionBeforeHide = null;
    };

    /**
     * Переход по внутренней ссылке из текста: открывает нужный раздел,
     * при необходимости раскрывает конкретный блок и обновляет адрес,
     * чтобы ссылку можно было скопировать или переслать.
     *
     * При `record` текущее место попадает в историю — по ней работает
     * кнопка «назад».
     */
    navigateRef.current = (section, anchor, record = true) => {
      if (record) {
        // Прямой переход не должен возвращать прокрутку прежнего места.
        pendingScrollRef.current = null;
        const previous = locationRef.current;
        const nextAnchor = anchor ?? null;
        if (
          previous &&
          previous.section &&
          (previous.section !== section || previous.anchor !== nextAnchor)
        ) {
          const container = getActiveScrollContainer();
          setNavHistory((history) => [
            ...history,
            { ...previous, scrollTop: container?.scrollTop ?? null },
          ]);
        }
      }
      closedSection = null;
      closedByUser = false;
      locationSection = section;
      showSection(section, anchor, true);
      try {
        const url = new URL(window.location.href);
        url.hash = anchor
          ? `${section}/${encodeURIComponent(anchor)}`
          : section;
        window.history.replaceState(null, '', url.toString());
      } catch {
        // Адрес менять не обязательно — достаточно внутреннего состояния.
      }
    };

    // Первичное открытие: адрес точнее, параметры запуска — запасной вариант.
    const initialPreviousSection = readLastSection();
    applyLocationSection();
    applyLaunchSection(false, initialPreviousSection);

    // Некоторые клиенты VK дописывают параметры запуска после загрузки страницы,
    // поэтому проверяем ещё пару раз с небольшой задержкой.
    [300, 1000, 2000].forEach((delay) =>
      later(delay, () => {
        applyLocationSection();
        applyLaunchSection(false, initialPreviousSection);
      }),
    );

    // Смена hash без перезагрузки: если в адресе больше нет раздела
    // (например, открыли меню), закрываем ранее открытое окно.
    const handleHashChange = () => {
      const section = readLocationSection();
      closedSection = null;
      if (section) {
        closedByUser = false;
      }
      locationSection = section;
      showSection(section, readLocationAnchor());
    };
    window.addEventListener('hashchange', handleHashChange);

    /**
     * На телефоне клиент VK не уничтожает WebView при закрытии виджета,
     * поэтому React-состояние (открытое окно) переживает закрытие. Сбрасываем
     * его, чтобы при следующем запуске открывался раздел, на который нажали.
     */
    const isMobileClient = () =>
      window.matchMedia('(pointer: coarse)').matches ||
      window.matchMedia('(max-width: 767px)').matches;

    const handleHide = () => {
      if (!isMobileClient()) {
        return;
      }
      sectionBeforeHide = readLastSection();
      setActiveModal(null);
      // VKUI закрывает окно анимацией и ждёт `transitionend`. В скрытом
      // WebView анимации и таймеры замирают, событие не приходит, и
      // «закрывающаяся» страница навсегда остаётся в разметке. При
      // возврате её полноэкранная обёртка лежит поверх новой страницы и
      // перехватывает касания: нет скролла и не работают кнопки.
      // Пересоздаём модальное дерево, чтобы от этого состояния не
      // осталось следа.
      setModalKey((key) => key + 1);
      hiddenHandled = true;
      // `closedSection` не сбрасываем: иначе после сворачивания WebView
      // закрытое окно может открыться снова из параметров запуска.
      fragmentSection = null;
      fragmentSeen = false;
      locationSection = null;
    };

    /**
     * Возвращает окно, соответствующее последнему выбору в виджете.
     *
     * Если при возврате ВК передал другой раздел (свежий фрагмент или новые
     * параметры запуска), это новый выбор пользователя — открываем именно его
     * и снимаем «закрыто пользователем». Иначе восстанавливаем прежнее
     * состояние по приоритету: фрагмент → адрес страницы → параметры запуска.
     */
    const handleRestore = () => {
      if (!isMobileClient()) {
        return;
      }

      if (hiddenHandled) {
        // Страховка на случай, если скрытие и восстановление пришли до
        // коммита React: начинаем с чистого модального дерева.
        setModalKey((key) => key + 1);
        hiddenHandled = false;
      }

      const previous = sectionBeforeHide ?? readLastSection();

      void getSectionFromVk().then((raw) => {
        const launch = normalizeSectionId(raw);
        const knownLaunch = isKnownSection(launch) ? launch : null;
        const fresh = fragmentSection ?? knownLaunch;

        // Новый раздел, выбранный в виджете: открываем его, даже если до
        // сворачивания было открыто (или закрыто) другое окно. Без этого
        // состояние «залипало» на прошлой странице или показывалось пустое
        // меню после закрытия окна.
        if (fresh && fresh !== previous && fresh !== closedSection) {
          closedSection = null;
          closedByUser = false;
          appliedLaunchSection = fresh;
          fragmentSection = fresh;
          fragmentSeen = true;
          showSection(fresh);
          return;
        }

        if (fragmentSection) {
          showSection(fragmentSection);
          applyLaunchSection(false, previous);
          return;
        }

        const location = applyLocationSection(true);
        applyLaunchSection(!location, previous);
      });

      // VK может обновить параметры запуска уже после восстановления.
      [300, 1000].forEach((delay) =>
        later(delay, () => applyLaunchSection(false, previous)),
      );
    };

    // События браузера: сворачивание вкладки и возврат из bfcache.
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        handleHide();
      } else {
        handleRestore();
      }
    };
    const handlePageHide = () => handleHide();
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        handleRestore();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('pageshow', handlePageShow);

    // События VK Bridge: приложение скрыли/восстановили или сменили фрагмент.
    const unsubscribeNavigation = subscribeNavigation((event) => {
      if (event.type === 'fragment') {
        applyFragmentSection(getSectionFromUrl(event.location));
        return;
      }
      if (event.type === 'hide') {
        handleHide();
        return;
      }
      handleRestore();
    });

    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      window.removeEventListener('hashchange', handleHashChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('pageshow', handlePageShow);
      unsubscribeNavigation();
    };
  }, []);

  // Текущее место в окне: нужно, чтобы при переходе по внутренней ссылке
  // записать в историю именно то место, откуда ушли.
  useEffect(() => {
    locationRef.current = activeModal
      ? { section: activeModal, anchor: activeAnchor ?? null }
      : null;
  }, [activeModal, activeAnchor]);

  // Возврат позиции прокрутки после перехода «назад»: ждём отрисовку окна
  // и завершение анимации перехода VKUI.
  useEffect(() => {
    const target = pendingScrollRef.current;
    if (target === null || activeModal === null) {
      return;
    }
    const timer = window.setTimeout(() => {
      const container = getActiveScrollContainer();
      if (container) {
        container.scrollTop = target;
      }
      pendingScrollRef.current = null;
    }, 80);
    return () => window.clearTimeout(timer);
  }, [activeModal, activeAnchor]);

  // Узнаём роль пользователя в сообществе: администраторам показываем
  // ссылку на редактор, чтобы его можно было открыть внутри ВК и получить
  // пользовательский токен для рейтинга через VK Bridge.
  useEffect(() => {
    void getLaunchParams().then((params) => {
      const embedded = isVkEmbedded() || Boolean(params.appId);

      // Вне ВК (обычный браузер) иконка остаётся: редактор всё равно
      // закрыт паролем, который проверяется на сервере.
      if (!embedded) {
        setCanOpenAdmin(true);
        return;
      }

      // Внутри ВК показываем шестерёнку только руководству сообщества.
      // Роль приходит от клиента ВКонтакте в параметре vk_viewer_group_role.
      setCanOpenAdmin(
        params.groupRole !== null && ADMIN_GROUP_ROLES.has(params.groupRole),
      );
    });
  }, []);

  // Успешное уведомление скрываем сами, а ошибку оставляем на экране:
  // текст ошибки VK длинный, и за 5 секунд его не прочитать.
  useEffect(() => {
    if (!toast || !toast.success) {
      return;
    }
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  /**
   * Подставляет ссылки, изменённые в редакторе, в плитки меню.
   * `menu.ts` остаётся значениями по умолчанию.
   */
  const resolveTile = (item: MenuItem): MenuItem => {
    if (!isEditableTileId(item.id)) {
      return item;
    }
    const link = tileLinks[item.id];
    if (item.kind === 'app') {
      return { ...item, appId: link.appId ?? item.appId, url: link.url };
    }
    if (item.kind === 'link') {
      return { ...item, url: link.url };
    }
    return item;
  };

  /** Закрывает окно и сбрасывает раздел, чтобы оно не открылось повторно. */
  const handleModalClose = () => {
    closeModalRef.current(activeModal);
    setActiveModal(null);
    setActiveAnchor(null);
    setNavHistory((history) => (history.length === 0 ? history : []));
    pendingScrollRef.current = null;
  };

  const handleTileClick = (item: MenuItem) => {
    if (item.kind === 'app') {
      void openVkApp(item.appId, item.url);
      return;
    }
    if (item.kind === 'link') {
      openVkLink(item.url);
      return;
    }
    // Открытие раздела из меню — новый корень навигации: историю сбрасываем.
    setNavHistory((history) => (history.length === 0 ? history : []));
    pendingScrollRef.current = null;
    setActiveModal(item.id);
    setActiveAnchor(null);
  };

  /** Открывает раздел по внутренней ссылке из содержимого окна. */
  const handleInternalNavigate = (section: string, anchor?: string) => {
    if (!MODAL_IDS.has(section)) {
      return;
    }
    navigateRef.current(section, anchor);
  };

  /** Возвращает к месту, откуда пользователь перешёл по внутренней ссылке. */
  const handleNavigateBack = () => {
    if (navHistory.length === 0) {
      return;
    }
    const entry = navHistory[navHistory.length - 1];
    // К якорю прокрутит раскрытие раздела; иначе вернём сохранённую позицию.
    pendingScrollRef.current = entry.anchor ? null : entry.scrollTop;
    navigateRef.current(entry.section, entry.anchor ?? undefined, false);
    setNavHistory(navHistory.slice(0, -1));
  };

  /**
   * Переводит ошибку VK в понятный текст.
   *
   * Самая частая ошибка установки — `One of the parameters specified was
   * missing or invalid: tiles[0].icon_id is empty` либо
   * `...images <префикс>_<номер>...`: VK не нашёл картинку плитки в коллекции
   * того сообщества, куда ставится виджет, или картинка принадлежит другому
   * приложению. Приложение загружает картинки в коллекцию выбранного
   * сообщества само, поэтому подсказываем просто повторить установку.
   */
  const widgetErrorMessage = (message: string): string => {
    if (/icon_id|tiles|images/i.test(message)) {
      return (
        `${message}. VK не принял картинки плиток: они принадлежат другому ` +
        'приложению или сообществу. Нажмите «Виджет» ещё раз — приложение ' +
        'загрузит картинки в коллекцию этого сообщества. Если ошибка ' +
        'повторится, проверьте право app_widget у ключа сообщества и ' +
        'запустите npm run widget:icons с ключом этого сообщества, затем ' +
        'npm run build и переустановите виджет.'
      );
    }
    return message;
  };

  const handleInstallWidget = async () => {
    setInstalling(true);
    // Сразу показываем, что кнопка нажата: запросы к VK могут занять
    // несколько секунд, и без сообщения интерфейс выглядел зависшим.
    setToast({ success: true, text: 'Проверяю виджет в сообществе…' });

    try {
      // Сначала пробуем обновить уже установленный виджет: VK хранит его `code`
      // с момента установки и сам по себе его не меняет, поэтому после правок
      // в сообществе остаётся старый блок (например, список вместо плиток).
      const updated = await updateCommunityWidget(DEFAULT_WIDGET_TYPE);

      if (updated.ok) {
        setToast({
          success: !updated.message,
          text:
            updated.message ??
            'Виджет обновлён: иконки загружены, плитки с картинками. Если в сообществе всё ещё список — обновите страницу.',
        });
        return;
      }

      // Виджет ещё не установлен или обновить не разрешили — открываем установку.
      // Здесь VK сначала попросит добавить приложение в сообщество, поэтому
      // сообщаем пользователю, что нужно выбрать сообщество в окне ВКонтакте.
      setToast({
        success: true,
        text: 'Открываю установку виджета… Выберите сообщество в окне ВКонтакте.',
      });
      const result = await installCommunityWidget(DEFAULT_WIDGET_TYPE);

      if (result.ok) {
        setToast({
          success: !result.message,
          text:
            result.message ??
            'Виджет установлен. Проверьте верхнюю часть страницы сообщества.',
        });
        return;
      }

      const text =
        result.reason === 'denied'
          ? 'Установка виджета отменена.'
          : result.reason === 'not-in-vk'
            ? 'Установить виджет можно только внутри ВКонтакте.'
            : widgetErrorMessage(result.message);

      setToast({ success: false, text });
    } catch (error) {
      console.error('[widget] установка не удалась', error);
      setToast({
        success: false,
        text: widgetErrorMessage(
          error instanceof Error && error.message
            ? error.message
            : 'Не удалось установить виджет. Попробуйте ещё раз.',
        ),
      });
    } finally {
      setInstalling(false);
    }
  };

  if (isAdminContentRoute()) {
    return <AdminEditor />;
  }

  return (
    <Panel className="menu-panel">
      <PanelHeader
        after={
          <>
            {canOpenAdmin ? (
              <PanelHeaderButton
                aria-label="Админка"
                title="Админка"
                onClick={() => {
                  window.location.href = `${import.meta.env.BASE_URL}admin/content/edit`;
                }}
              >
                <Icon24Settings />
              </PanelHeaderButton>
            ) : null}
            <PanelHeaderButton
              className="menu-header__widget"
              aria-label="Установить виджет в сообщество"
              disabled={installing}
              onClick={() => void handleInstallWidget()}
            >
              <Icon24Add />
              {installing ? '…' : 'Виджет'}
            </PanelHeaderButton>
          </>
        }
      >
        ► МЕНЮ
      </PanelHeader>

      <div className="tiles">
        {MENU_ITEMS.map((item) => {
          const resolved = resolveTile(item);
          return (
            <Tile
              key={item.id}
              item={resolved}
              onClick={() => handleTileClick(resolved)}
            />
          );
        })}
      </div>

      <InfoModal
        key={modalKey}
        activeModal={activeModal}
        activeAnchor={activeAnchor}
        canGoBack={navHistory.length > 0}
        onBack={handleNavigateBack}
        onNavigate={handleInternalNavigate}
        onClose={handleModalClose}
      />

      {toast && (
        <Snackbar
          onClose={() => setToast(null)}
          before={toast.success ? <Icon24Done /> : undefined}
        >
          {toast.text}
        </Snackbar>
      )}
    </Panel>
  );
};

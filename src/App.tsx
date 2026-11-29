import { useEffect, useState } from 'react';
import { Panel, PanelHeader, PanelHeaderButton, Snackbar } from '@vkontakte/vkui';
import { Icon24Add, Icon24Done } from '@vkontakte/icons';
import { InfoModal } from './components/InfoModal';
import { Tile } from './components/Tile';
import { MENU_ITEMS, isModalItem } from './data/menu';
import type { MenuItem } from './data/menu';
import { isEditableTileId, useTileLinks } from './data/linkStore';
import {
  getSectionFromVk,
  installCommunityWidget,
  openVkApp,
  openVkLink,
  subscribeNavigation,
  updateCommunityWidget,
} from './vkBridge';
import {
  DEFAULT_WIDGET_TYPE,
  getSectionFromLocation,
  getSectionFromUrl,
  normalizeSectionId,
} from './widget';
import { AdminEditor } from './admin/AdminEditor';

interface Toast {
  success: boolean;
  text: string;
}

/** id разделов, которые открываются модальными окнами. */
const MODAL_IDS = new Set(MENU_ITEMS.filter(isModalItem).map((item) => item.id));

/**
 * Админка содержимого открывается по адресу `<base>/admin/content/edit`
 * (в опубликованной версии — `/worldmenu/admin/content/edit`).
 */
const ADMIN_CONTENT_SUFFIX = '/admin/content/edit';

const isAdminContentRoute = (): boolean =>
  window.location.pathname.replace(/\/+$/, '').endsWith(ADMIN_CONTENT_SUFFIX);

export const App = () => {
  const [activeModal, setActiveModal] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const tileLinks = useTileLinks();

  // Виджет сообщества ведёт на vk.ru/app<id>_-<group>#<раздел> — VK передаёт
  // фрагмент в параметре запуска `hash`, по нему сразу открываем нужное окно.
  useEffect(() => {
    const isKnownSection = (value: string | null): value is string =>
      Boolean(value) && MODAL_IDS.has(value as string);

    /** Открывает раздел, если он известен; иначе состояние не меняется. */
    const openSection = (raw: string | null) => {
      const section = normalizeSectionId(raw);
      if (isKnownSection(section)) {
        setActiveModal(section);
      }
    };

    /** Открывает раздел или закрывает окно, если раздела нет. */
    const applySection = (raw: string | null) => {
      const section = normalizeSectionId(raw);
      setActiveModal(isKnownSection(section) ? section : null);
    };

    const openSectionFromLocation = () => openSection(getSectionFromLocation());
    // На мобильных клиентах адрес WebView может не содержать фрагмент —
    // тогда раздел приходит только через bridge (`hash` в параметрах запуска).
    const openSectionFromVk = () => {
      void getSectionFromVk().then(openSection);
    };

    openSectionFromLocation();
    openSectionFromVk();

    // Некоторые клиенты VK дописывают параметры запуска после загрузки страницы,
    // поэтому проверяем ещё пару раз с небольшой задержкой.
    const retries = [300, 1000, 2000].map((delay) =>
      window.setTimeout(() => {
        openSectionFromLocation();
        openSectionFromVk();
      }, delay),
    );

    // Смена hash без перезагрузки: если в адресе больше нет раздела
    // (например, открыли меню), закрываем ранее открытое окно.
    const handleHashChange = () => applySection(getSectionFromLocation());
    window.addEventListener('hashchange', handleHashChange);

    /**
     * На телефоне клиент VK не уничтожает WebView при закрытии виджета,
     * поэтому React-состояние (открытое окно) переживает закрытие. Сбрасываем
     * его, чтобы при следующем запуске открывался раздел, на который нажали.
     */
    const isMobileClient = () =>
      window.matchMedia('(pointer: coarse)').matches ||
      window.matchMedia('(max-width: 767px)').matches;

    /** Закрывает окно и заново определяет раздел из параметров запуска. */
    const resetToLaunchSection = () => {
      setActiveModal(null);
      openSectionFromLocation();
      openSectionFromVk();
    };

    const handleHide = () => {
      if (isMobileClient()) {
        setActiveModal(null);
      }
    };

    const handleRestore = () => {
      if (isMobileClient()) {
        resetToLaunchSection();
      }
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
        applySection(getSectionFromUrl(event.location));
        return;
      }
      if (event.type === 'hide') {
        handleHide();
        return;
      }
      handleRestore();
    });

    return () => {
      retries.forEach((timer) => window.clearTimeout(timer));
      window.removeEventListener('hashchange', handleHashChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('pageshow', handlePageShow);
      unsubscribeNavigation();
    };
  }, []);

  // Уведомление об установке виджета скрываем самостоятельно.
  useEffect(() => {
    if (!toast) {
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

  const handleTileClick = (item: MenuItem) => {
    if (item.kind === 'app') {
      void openVkApp(item.appId, item.url);
      return;
    }
    if (item.kind === 'link') {
      openVkLink(item.url);
      return;
    }
    setActiveModal(item.id);
  };

  const handleInstallWidget = async () => {
    setInstalling(true);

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
            : result.message;

      setToast({ success: false, text });
    } catch {
      setToast({ success: false, text: 'Не удалось установить виджет. Попробуйте ещё раз.' });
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
          <PanelHeaderButton
            aria-label="Установить виджет в сообщество"
            disabled={installing}
            onClick={() => void handleInstallWidget()}
          >
            <Icon24Add />
            {installing ? '…' : 'Виджет'}
          </PanelHeaderButton>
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

      <InfoModal activeModal={activeModal} onClose={() => setActiveModal(null)} />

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

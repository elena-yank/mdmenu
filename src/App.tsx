import { useEffect, useState } from 'react';
import { Panel, PanelHeader, PanelHeaderButton, Snackbar } from '@vkontakte/vkui';
import { Icon24Add, Icon24Done } from '@vkontakte/icons';
import { InfoModal } from './components/InfoModal';
import { Tile } from './components/Tile';
import { MENU_ITEMS, isModalItem } from './data/menu';
import type { MenuItem } from './data/menu';
import { installCommunityWidget, openVkApp, openVkLink, updateCommunityWidget } from './vkBridge';
import { DEFAULT_WIDGET_TYPE, getSectionFromLocation } from './widget';

interface Toast {
  success: boolean;
  text: string;
}

/** id разделов, которые открываются модальными окнами. */
const MODAL_IDS = new Set(MENU_ITEMS.filter(isModalItem).map((item) => item.id));

export const App = () => {
  const [activeModal, setActiveModal] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);

  // Виджет сообщества ведёт на vk.ru/app<id>_-<group>#<раздел> — VK передаёт
  // фрагмент в параметре запуска `hash`, по нему сразу открываем нужное окно.
  useEffect(() => {
    const openSectionFromLocation = () => {
      const section = getSectionFromLocation();
      if (section && MODAL_IDS.has(section)) {
        setActiveModal(section);
      }
    };

    openSectionFromLocation();
    // Некоторые клиенты VK дописывают параметры запуска после загрузки страницы,
    // поэтому проверяем ещё пару раз с небольшой задержкой.
    const retries = [300, 1000].map((delay) =>
      window.setTimeout(openSectionFromLocation, delay),
    );

    window.addEventListener('hashchange', openSectionFromLocation);
    return () => {
      retries.forEach((timer) => window.clearTimeout(timer));
      window.removeEventListener('hashchange', openSectionFromLocation);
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
        {MENU_ITEMS.map((item) => (
          <Tile key={item.id} item={item} onClick={() => handleTileClick(item)} />
        ))}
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

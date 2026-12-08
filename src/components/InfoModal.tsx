import {
  Button,
  Div,
  ModalPage,
  ModalPageHeader,
  ModalRoot,
  PanelHeaderButton,
  Spacing,
} from '@vkontakte/vkui';
import { Icon24ChevronLeft, Icon24Dismiss } from '@vkontakte/icons';
import { MENU_ITEMS, isModalItem } from '../data/menu';
import { getModalContent, useContent } from '../data/contentStore';
import { ModalBlocks } from './ModalBlocks';
import { RatingTable } from './RatingTable';

interface InfoModalProps {
  activeModal: string | null;
  /** Якорь блока, который нужно раскрыть (часть ссылки после «/»). */
  activeAnchor?: string | null;
  /** Есть ли куда вернуться по внутренней навигации. */
  canGoBack?: boolean;
  /** Возврат к месту, откуда перешли по внутренней ссылке. */
  onBack?: () => void;
  /** Переход по внутренней ссылке из содержимого окна. */
  onNavigate?: (section: string, anchor?: string) => void;
  onClose: () => void;
}

/**
 * Один ModalRoot на всё приложение: активное окно определяется по id плитки.
 * Содержимое берётся из хранилища — его можно менять в визуальном редакторе
 * по адресу `/mdmenu/admin/content/edit`. Рейтинг показывается внизу
 * страницы «Информация», под всеми текстами и разделами.
 */
export const InfoModal = ({
  activeModal,
  activeAnchor,
  canGoBack,
  onBack,
  onNavigate,
  onClose,
}: InfoModalProps) => {
  const content = useContent();

  return (
    <ModalRoot activeModal={activeModal} onClose={onClose}>
      {MENU_ITEMS.filter(isModalItem).map((item) => {
        const modal = getModalContent(item, content);

        return (
          <ModalPage
            key={item.id}
            id={item.id}
            onClose={onClose}
            // На телефоне VKUI по умолчанию открывает окно на 75% высоты и
            // разрешает развернуть его свайпом. В WebView ВК жест срабатывает
            // ненадёжно, поэтому сразу раскрываем окно на весь экран — контент
            // при этом становится прокручиваемым.
            settlingHeight={100}
            header={
              <ModalPageHeader
                before={
                  // Кнопка «назад» появляется только после перехода по
                  // внутренней ссылке и возвращает туда, откуда он сделан.
                  canGoBack && onBack ? (
                    <PanelHeaderButton onClick={onBack} aria-label="Назад">
                      <Icon24ChevronLeft />
                    </PanelHeaderButton>
                  ) : undefined
                }
                after={
                  <PanelHeaderButton onClick={onClose} aria-label="Закрыть">
                    <Icon24Dismiss />
                  </PanelHeaderButton>
                }
              >
                {modal.modalTitle}
              </ModalPageHeader>
            }
          >
            <Div>
              <ModalBlocks
                blocks={modal.blocks}
                activeAnchor={activeAnchor}
                onNavigate={onNavigate}
              />
              {/* Рейтинг показываем только на странице «Информация». */}
              {item.id === 'info' ? <RatingTable /> : null}
            </Div>
            {/*
              Кнопка закреплена внизу области прокрутки: в длинных окнах
              (например, «Персонажи») на телефоне до неё иначе сложно добраться.
            */}
            <div className="modal-actions">
              {/*
                Кнопка внизу ведёт назад по истории переходов, если пользователь
                попал в окно по внутренней ссылке (якорю), и возвращает в меню,
                если окно открыто прямо из главного экрана.
              */}
              <Button
                size="l"
                mode="secondary"
                stretched
                onClick={canGoBack && onBack ? onBack : onClose}
              >
                {canGoBack
                  ? '↩ НАЗАД'
                  : modal.closeLabel ?? '↩ ВЕРНУТЬСЯ В МЕНЮ'}
              </Button>
            </div>
            <Spacing size={8} />
          </ModalPage>
        );
      })}
    </ModalRoot>
  );
};

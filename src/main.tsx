import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { AdaptivityProvider, AppRoot, ConfigProvider } from '@vkontakte/vkui';
import '@vkontakte/vkui/dist/vkui.css';
import './styles.css';
import { App } from './App';
import { initVk, subscribeAppearance } from './vkBridge';
import type { Appearance } from './vkBridge';
import { startContentSync } from './data/remoteContent';
import { setCurrentUser } from './data/userStore';

/**
 * Корневой компонент: провайдеры VKUI + инициализация vk-bridge.
 */
const Root = () => {
  const [appearance, setAppearance] = useState<Appearance>('light');

  useEffect(() => {
    // VKWebAppInit обязателен для мини-приложения.
    // Заодно запоминаем пользователя: его строка нужна в таблице рейтинга.
    void initVk().then((user) => {
      if (user) {
        setCurrentUser(user);
      }
    });

    // Содержимое окон берём с сервера, чтобы правки из админки приходили
    // во все клиенты (включая WebView ВК), а не жили в одном браузере.
    const stopContentSync = startContentSync();

    // Следим за темой оформления VK (светлая/тёмная)
    const unsubscribeAppearance = subscribeAppearance(setAppearance);

    return () => {
      stopContentSync();
      unsubscribeAppearance();
    };
  }, []);

  return (
    <ConfigProvider appearance={appearance}>
      <AdaptivityProvider>
        <AppRoot>
          <App />
        </AppRoot>
      </AdaptivityProvider>
    </ConfigProvider>
  );
};

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);

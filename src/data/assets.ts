import infoImage from '../assets/info.png';
import adminImage from '../assets/admin.png';
import quibblerImage from '../assets/quibbler.png';
import hpworldImage from '../assets/hpworld.jpg';
import hpschoolImage from '../assets/hpschool.jpg';
import lanaImage from '../assets/lana.jpg';
import grifImage from '../assets/grif.jpg';
import ravenImage from '../assets/raven.jpg';
import pufImage from '../assets/puf.jpg';
import slyImage from '../assets/sly.jpg';
import designerImage from '../assets/designer.jpg';
import zavhozImage from '../assets/zavhoz.jpg';
import anketaImage from '../assets/anketa.jpg';

/**
 * Картинки из `src/assets`, доступные в редакторе как «быстрый выбор».
 * Пользователь может как выбрать готовую картинку, так и загрузить свою
 * (файл сохраняется в контент как data URL) или вставить внешний URL.
 */
export const CONTENT_ASSETS: { label: string; url: string }[] = [
  { label: 'Информация (плитка)', url: infoImage },
  { label: 'Администрация (плитка)', url: adminImage },
  { label: 'Придира (плитка)', url: quibblerImage },
  { label: 'Мир Гарри Поттера', url: hpworldImage },
  { label: 'Школа Хогвартс', url: hpschoolImage },
  { label: 'Лана МакДауэл', url: lanaImage },
  { label: 'Минерва МакГонагалл', url: grifImage },
  { label: 'Филиус Флитвик', url: ravenImage },
  { label: 'Помона Стебель', url: pufImage },
  { label: 'Северус Снейп', url: slyImage },
  { label: 'Одетте Линчевски', url: designerImage },
  { label: 'Гаррик Олливандер', url: zavhozImage },
  { label: 'Рейчел Агирре', url: anketaImage },
];

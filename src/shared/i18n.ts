import type { AppLanguage, NavTab } from './types';

export const TRANSLATIONS: Record<
  AppLanguage,
  {
    nav: Record<NavTab, string>;
    tagline: string;
    sendLove: string;
    signOut: string;
    lighthouseTitle: string;
    arenaTitle: string;
    chatTitle: string;
    usTitle: string;
    memoriesTitle: string;
    meTitle: string;
  }
> = {
  en: {
    nav: { play: 'Play', arena: 'Arena', chat: 'Chat', us: 'Us', memories: 'Memories', me: 'Me' },
    tagline: 'Two lights, one heart — across any distance.',
    sendLove: 'Send love',
    signOut: 'Sign out',
    lighthouseTitle: 'The Lighthouse',
    arenaTitle: 'Couples Arena',
    chatTitle: 'Chats',
    usTitle: 'Just Us',
    memoriesTitle: 'Our Memories',
    meTitle: 'Profile & Sanctuary',
  },
  fr: {
    nav: { play: 'Jouer', arena: 'Arène', chat: 'Chat', us: 'Nous', memories: 'Souvenirs', me: 'Moi' },
    tagline: 'Deux lumières, un cœur — malgré la distance.',
    sendLove: 'Envoyer de l’amour',
    signOut: 'Se déconnecter',
    lighthouseTitle: 'Le Phare',
    arenaTitle: 'Arène des Couples',
    chatTitle: 'Discussions',
    usTitle: 'Nous Deux',
    memoriesTitle: 'Nos Souvenirs',
    meTitle: 'Profil & Sanctuaire',
  },
  es: {
    nav: { play: 'Jugar', arena: 'Arena', chat: 'Chat', us: 'Juntos', memories: 'Recuerdos', me: 'Yo' },
    tagline: 'Dos luces, un corazón — sin importar la distancia.',
    sendLove: 'Enviar amor',
    signOut: 'Cerrar sesión',
    lighthouseTitle: 'El Faro',
    arenaTitle: 'Arena de Parejas',
    chatTitle: 'Conversaciones',
    usTitle: 'Solo Nosotros',
    memoriesTitle: 'Nuestros Recuerdos',
    meTitle: 'Perfil y Santuario',
  },
};

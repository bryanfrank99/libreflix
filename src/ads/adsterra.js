export const ADSTERRA = {
  // Popunder (global). Cargar una sola vez.
  popunderSrc: 'https://aarems.org/1e/61/db/1e61db803a0afdda25c86454b608a70d8.js',
  // Social Bar (global). Cargar una sola vez.
  socialBarSrc: 'https://bancadeltempoidea.org/8b/8a/18/8b8a1832c45f07be9e206685cf601238.js',
  // Native Banner: requiere el contenedor con este ID exacto.
  native: {
    src: 'https://bancadeltempoidea.org/79f8e161620fb520cbf06450618dfd7b/invoke.js',
    containerId: 'container-79f8e161620fb520cbf06450618dfd7b',
  },
  // Smartlink (enlace directo).
  smartlink: 'https://directyp.org/4/ae8a4017c95855ef071746c6b3c3f0cc',
  // Banners: atOptions + invoke.js (se renderizan dentro de iframes para no romper la SPA).
  banners: {
    '468x60': {
      key: '01f0f36811a585d52525b3236db94c14',
      format: 'iframe',
      height: 60,
      width: 468,
      src: 'https://bancadeltempoidea.org/01f0f36811a585d52525b3236db94c14/invoke.js',
    },
    '300x250': {
      key: 'e2ce58ea625ea8237606c1ff64085c45',
      format: 'iframe',
      height: 250,
      width: 300,
      src: 'https://bancadeltempoidea.org/e2ce58ea625ea8237606c1ff64085c45/invoke.js',
    },
    '160x600': {
      key: '600887d6595fa07049090c185abbcd52',
      format: 'iframe',
      height: 600,
      width: 160,
      src: 'https://bancadeltempoidea.org/600887d6595fa07049090c185abbcd52/invoke.js',
    },
    '160x300': {
      key: 'f6afc9c3ce150229578e87265235bbd2',
      format: 'iframe',
      height: 300,
      width: 160,
      src: 'https://bancadeltempoidea.org/f6afc9c3ce150229578e87265235bbd2/invoke.js',
    },
    '320x50': {
      key: 'e16113342d8c1e9b715a9459dc5c9ede',
      format: 'iframe',
      height: 50,
      width: 320,
      src: 'https://bancadeltempoidea.org/e16113342d8c1e9b715a9459dc5c9ede/invoke.js',
    },
    '728x90': {
      key: '071cc1ea9111ace4c1526077890011c8',
      format: 'iframe',
      height: 90,
      width: 728,
      src: 'https://bancadeltempoidea.org/071cc1ea9111ace4c1526077890011c8/invoke.js',
    },
  },
}

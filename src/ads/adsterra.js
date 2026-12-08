export const ADSTERRA = {
  // Popunder (global). Cargar una sola vez.
  popunderSrc: 'https://aarems.org/1/e61db803a0afdda25c86454b608a70d8',
  // Social Bar (global). Cargar una sola vez.
  socialBarSrc: 'https://bancadeltempoidea.org/14/8b8a1832c45f07be9e206685cf601238',
  // Native Banner: requiere el contenedor con este ID exacto.
  native: {
    src: 'https://bancadeltempoidea.org/21/79f8e161620fb520cbf06450618dfd7b',
    containerId: 'container-79f8e161620fb520cbf06450618dfd7b',
  },
  // Smartlink (enlace directo). También se abre en clicks (modo agresivo).
  smartlink: 'https://directyp.org/4/ae8a4017c95855ef071746c6b3c3f0cc',
  // Banners: atOptions + invoke.js (se renderizan dentro de iframes para no romper la SPA).
  banners: {
    '468x60': {
      key: '01f0f36811a585d52525b3236db94c14',
      format: 'iframe',
      height: 60,
      width: 468,
      params: {},
      src: 'https://bancadeltempoidea.org/22/01f0f36811a585d52525b3236db94c14',
    },
    '300x250': {
      key: 'e2ce58ea625ea8237606c1ff64085c45',
      format: 'iframe',
      height: 250,
      width: 300,
      params: {},
      src: 'https://bancadeltempoidea.org/22/e2ce58ea625ea8237606c1ff64085c45',
    },
    '160x600': {
      key: '600887d6595fa07049090c185abbcd52',
      format: 'iframe',
      height: 600,
      width: 160,
      params: {},
      src: 'https://bancadeltempoidea.org/22/600887d6595fa07049090c185abbcd52',
    },
    '160x300': {
      key: 'f6afc9c3ce150229578e87265235bbd2',
      format: 'iframe',
      height: 300,
      width: 160,
      params: {},
      src: 'https://bancadeltempoidea.org/22/f6afc9c3ce150229578e87265235bbd2',
    },
    '320x50': {
      key: 'e16113342d8c1e9b715a9459dc5c9ede',
      format: 'iframe',
      height: 50,
      width: 320,
      params: {},
      src: 'https://bancadeltempoidea.org/22/e16113342d8c1e9b715a9459dc5c9ede',
    },
    '728x90': {
      key: '071cc1ea9111ace4c1526077890011c8',
      format: 'iframe',
      height: 90,
      width: 728,
      params: {},
      src: 'https://bancadeltempoidea.org/22/071cc1ea9111ace4c1526077890011c8',
    },
  },
}
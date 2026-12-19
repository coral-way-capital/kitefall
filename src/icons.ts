const paths: Record<string, string> = {
  phone: 'M7 2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2V4q0-2 2-2ZM10 5h4M11 18.5h2',
  shareNative: 'M9 5l3-3 3 3M12 2v13M7 8H4v13h16V8h-3',
  qr: 'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM6.5 6.5h.1M17.5 6.5h.1M6.5 17.5h.1M14 14v3h3v4M21 14h-3M21 18v3M14 21h-.1',
  kit: 'M8.5 3a3.5 3.5 0 0 0 7 0L22 6.2l-2 5-3-1.4V21H7V9.8l-3 1.4-2-5Z',
  people: 'M15 21v-2a5 5 0 00-5-5H7a5 5 0 00-5 5v2 M12.5 7a4 4 0 11-8 0 4 4 0 018 0Z M16 4a3.4 3.4 0 010 6.6 M17 14a5.5 5.5 0 015 5.5V21',
  globe: 'M22 12a10 10 0 11-20 0 10 10 0 0120 0Z M2 12h20 M12 2a16 16 0 000 20 16 16 0 000-20Z',
  share: 'M13 5h-6a3 3 0 00-3 3v9a3 3 0 003 3h9a3 3 0 003-3v-5 M11 13 21 3 M15 3h6v6',
  rank: 'M4 21V10h5v11 M9 21V4h6v17 M15 21V13h5v8 M2 21h20',
  chain: 'm10 13 4-4 M7 11l-2.1 2.1a4.9 4.9 0 007 7L15 18 M17 13l2.1-2.1a4.9 4.9 0 00-7-7L9 6',
  lock: 'M5 10h14v11H5z M8 10V7a4 4 0 018 0v3 M12 14v3',
  add: 'M4 12h16 M12 4v16',
  search: 'M17 10a7 7 0 11-14 0 7 7 0 0114 0Z M15 15l6 6',
  star: 'm12 2 3 6.5 7 .8-5.2 5 .9 7-5.7-3.4-6 3.3 1.1-7L2 9.4l7-.9Z',
  filter: 'M3 5h18l-7 8v6l-4 2v-8Z',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z M15 12a3 3 0 11-6 0 3 3 0 016 0Z',
  chart: 'M2 15h4l3-8 4 12 3-9 2 5h4',
  map: 'M3 6 9 3l6 3 6-3v15l-6 3-6-3-6 3V6Z M9 3v15 M15 6v15',
  pin: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1116 0Z M15 10a3 3 0 11-6 0 3 3 0 016 0Z',
  wind: 'M2 8h9a3 3 0 10-3-3 M2 12h17a3 3 0 10-3-3 M3 16h10a3 3 0 11-3 3',
  wave: 'M2 11c4-1 7-9 14-7 3 1 4 3 4 5-5-3-8 0-7 3 1 3 6 4 9 2 M2 15c3 0 5-1 7-4 M2 19c3 2 7-2 10-1 4 2 7 2 10 0',
  loop: 'M8.5 9C6 6.4 2 7.7 2 12s4.4 5.8 7.3 2.7L15 9c3.1-3.2 7-1 7 3 0 4.1-4.5 5.5-7.5 2.6L9 9 M5.5 5l3.7 4-5 .8',
  air: 'M2 18C7 6 13 5 20 6 M15 2l6 4-4 5 M2 22h6 M10 20l3-4 M16 19l2-3',
  down: 'm6 9 6 6 6-6',
  sound: 'M3 9h4l5-4v14l-5-4H3Z M16 8a6 6 0 010 8 M19 5a10 10 0 010 14',
  muted: 'M3 9h4l5-4v14l-5-4H3Z M16 9l6 6 M22 9l-6 6',
  settings: 'M10 2h4l.5 2.5 2.5 1.4 2.4-.7 2 3.5-1.8 1.9v2.8l1.8 1.9-2 3.5-2.4-.7-2.5 1.4L14 22h-4l-.5-2.5L7 18.1l-2.4.7-2-3.5 1.8-1.9v-2.8L2.6 8.7l2-3.5 2.4.7 2.5-1.4Z M15.5 12a3.5 3.5 0 11-7 0 3.5 3.5 0 017 0Z',
  fullscreen: 'M3 9V3h6 M15 3h6v6 M21 15v6h-6 M9 21H3v-6',
  exit: 'M9 3v6H3 M15 3v6h6 M15 21v-6h6 M9 21v-6H3',
  book: 'M12 6c-3-2-7-2-10-1v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1Zm0 0v14',
  trophy: 'M6 3h12v6a6 6 0 11-12 0Z M6 5H2v2c0 4 2 6 6 6 M18 5h4v2c0 4-2 6-6 6 M12 15v4 M7 21h10 M9 20h6',
  controls: 'M7.6 5h8.8c3 0 4.4 1.9 5 5l1 6c.6 4-2.6 5-4.8 2.7L15 16H9l-2.6 2.7C4.2 21 1 20 1.6 16l1-6c.6-3.1 2-5 5-5Z M7.5 9v4 M5.5 11h4 M15.2 12h.2 M18 9.8h.2',
  play: 'M6 3.5 20 12 6 20.5Z',
  pause: 'M6 4h3.5v16H6z M14.5 4H18v16h-3.5z',
  replay: 'M3 11a9 9 0 119 10c-4.3 0-8-2.3-9-6 M3 5v6h6 M10 9l5 3-5 3Z',
  camera: 'M2 7h5l1.5-3h7L17 7h5v13H2Z M16 13a4 4 0 11-8 0 4 4 0 018 0Z',
  upload: 'M12 16V3 M6 9l6-6 6 6 M3 15v5h18v-5',
  download: 'M12 3v12 M6 10l6 6 6-6 M3 15v5h18v-5',
  video: 'M2 6h13v12H2Z M15 10l7-4v12l-7-4',
  clock: 'M20 13a8 8 0 11-16 0 8 8 0 0116 0Z M10 2h4 M12 13l3-3 M18 7l2-2',
  close: 'M5 5l14 14 M19 5 5 19',
  back: 'M20 12H4 M11 5l-7 7 7 7',
  right: 'M3 12h17 M13 5l7 7-7 7',
  next: 'M9 5l7 7-7 7',
  check: 'M4 12l5 5L20 6',
  focus: 'M3 9V3h6 M15 3h6v6 M21 15v6h-6 M9 21H3v-6 M16 12a4 4 0 11-8 0 4 4 0 018 0Z',
  restart: 'M3 11a9 9 0 113 8 M3 4v7h7',
  flag: 'M5 22V3c5-4 9 4 15 0v11c-6 4-10-4-15 0',
  home: 'M2 11 12 3l10 8 M5 10v11h5v-7h4v7h5V10',
  kite: 'M3 17C4 5 11 0 21 4l-5 4C9 6 6 9 7 16L3 17Zm4 0 10 4L16 8',
  medal: 'M6 2h4l2 5 2-5h4l-3 7 M9 9 6 2 M19 15a7 7 0 11-14 0 7 7 0 0114 0Z M12 12v6',
}

export function icon(name: string) {
  const solid = name === 'play' || name === 'pause'
  return `<svg class="icon" width="24" height="24" viewBox="0 0 24 24" stroke="currentColor" stroke-width="${solid ? 1.1 : 1.85}" fill="${solid ? 'currentColor' : 'none'}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`
}

export function installIcons() {
  for (const el of document.querySelectorAll<HTMLElement>('i[data-icon]')) {
    el.outerHTML = icon(el.dataset.icon!)
  }
}

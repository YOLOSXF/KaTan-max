<template>
  <svg class="result-trophy" viewBox="0 0 80 88" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="rtGold" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#fff3b5"/><stop offset=".28" stop-color="#eabf61"/>
        <stop offset=".58" stop-color="#bc822e"/><stop offset=".82" stop-color="#e0aa4a"/>
        <stop offset="1" stop-color="#875019"/>
      </linearGradient>
      <linearGradient id="rtBowl" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#7d4812"/><stop offset=".2" stop-color="#cb9230"/>
        <stop offset=".45" stop-color="#ffe79c"/><stop offset=".63" stop-color="#efc165"/>
        <stop offset=".82" stop-color="#b57622"/><stop offset="1" stop-color="#69390d"/>
      </linearGradient>
      <linearGradient id="rtLid" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#fff5c3"/><stop offset=".55" stop-color="#e5b652"/>
        <stop offset="1" stop-color="#aa7024"/>
      </linearGradient>
      <linearGradient id="rtPedestal" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#98602d"/><stop offset="1" stop-color="#46210d"/>
      </linearGradient>
    </defs>
    <g stroke="#4b270c" stroke-linejoin="round" stroke-linecap="round">
      <g fill="none">
        <path d="M26 29C14 27 7 35 10 47c3 12 14 14 24 8" stroke-width="6.4"/>
        <path d="M54 29c12-2 19 6 16 18-3 12-14 14-24 8" stroke-width="6.4"/>
        <path d="M26 29C14 27 7 35 10 47c3 12 14 14 24 8" stroke="url(#rtGold)" stroke-width="4.2"/>
        <path d="M54 29c12-2 19 6 16 18-3 12-14 14-24 8" stroke="url(#rtGold)" stroke-width="4.2"/>
      </g>
      <path d="M20 25c1 17 8 28 20 36 12-8 19-19 20-36Z" fill="url(#rtBowl)" stroke-width="1.6"/>
      <ellipse cx="40" cy="25" rx="20" ry="5.6" fill="url(#rtGold)" stroke-width="1.8"/>
      <ellipse cx="40" cy="22.8" rx="16.1" ry="2.9" fill="url(#rtLid)" stroke="none"/>
      <g fill="none" stroke="#895319" stroke-width="1.15" opacity=".85" stroke-linecap="round">
        <path d="M31 37c3 8 15 8 18 0"/>
        <path d="M32.5 41.5c2 5 13 5 15 0"/>
        <path d="M35 45.2l2.5-2 2.5 2-2.5 2.1ZM41.5 45.2l2.5-2 2.5 2-2.5 2.1Z" fill="#a66d24" stroke="none"/>
      </g>
      <ellipse cx="40" cy="62" rx="7" ry="2.3" fill="url(#rtGold)" stroke-width="1.3"/>
      <path d="M36.5 61.5h7L42 67h-4Z" fill="url(#rtGold)" stroke-width="1.4"/>
      <path d="M37.5 67h5l3 4.5h-11Z" fill="url(#rtGold)" stroke-width="1.4"/>
      <rect x="25" y="71" width="30" height="4.5" rx="2" fill="url(#rtGold)" stroke-width="1.3"/>
      <path d="M23.5 75.5h33L62 82.5H18Z" fill="url(#rtPedestal)" stroke-width="1.5"/>
      <rect x="30" y="77" width="20" height="4.6" rx="1.2" fill="url(#rtGold)" stroke="none"/>
      <path d="M34 79.2h12" stroke="#8d581d" stroke-width=".8" fill="none"/>
      <rect x="17.5" y="82" width="45" height="4.4" rx="2.2" fill="url(#rtGold)" stroke-width="1.4"/>
      <path d="M26 31c3 11 8 19 14 25" fill="none" stroke="#fff0b0" stroke-width="1.1" opacity=".68"/>
    </g>
  </svg>
</template>

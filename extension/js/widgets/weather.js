import { el, svgIcon } from '../utils.js';

const WIND_ICON_PATHS = [
  'M17.7 7.7a2.5 2.5 0 1 1 1.8 4.3H2',
  'M9.6 4.6A2 2 0 1 1 11 8H2',
  'M12.6 19.4A2 2 0 1 0 14 16H2',
];

const UMBRELLA_ICON_PATHS = [
  'M22 12a10.06 10.06 1 0 0-20 0Z',
  'M12 12v8a2 2 0 0 0 4 0',
  'M12 2v1',
];

function weatherIconPaths(code, isDay = true) {
  if (code === 0 || code === 1) {
    if (!isDay) {
      return ['M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z'];
    }
    return [
      'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
      'M12 2v2',
      'M12 20v2',
      'M4.93 4.93l1.41 1.41',
      'M17.66 17.66l1.41 1.41',
      'M2 12h2',
      'M20 12h2',
      'M6.34 17.66l-1.41 1.41',
      'M19.07 4.93l-1.41 1.41',
    ];
  }
  if (code === 2) {
    if (!isDay) {
      return [
        'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z',
        'M13 22H7a4 4 0 1 1 3.87-5H13a2.5 2.5 0 0 1 0 5Z',
      ];
    }
    return [
      'M12 2v2',
      'M4.93 4.93l1.41 1.41',
      'M20 12h2',
      'M19.07 4.93l-1.41 1.41',
      'M15.947 12.65a4 4 0 0 0-5.925-4.128',
      'M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z',
    ];
  }
  if (code === 45 || code === 48) {
    return [
      'M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242',
      'M7 18h10',
      'M9 21h6',
    ];
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return [
      'M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242',
      'M8 19h.01',
      'M12 21h.01',
      'M16 19h.01',
    ];
  }
  if (code >= 95) {
    return [
      'M6 16.326A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 .5 8.973',
      'M13 12l-3 5h4l-3 5',
    ];
  }
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return [
      'M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242',
      'M8 19v2',
      'M12 19v2',
      'M16 19v2',
    ];
  }
  return ['M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z'];
}

function shortSlotLabel(label) {
  if (!label) return '';
  if (label.endsWith(':00')) return `${label.slice(0, 2)}h`;
  return label.replace(/am$/, 'a').replace(/pm$/, 'p');
}

function resolveHourlySlots(payload, currentTemp, isDay) {
  if (Array.isArray(payload.next_hours) && payload.next_hours.length >= 2) {
    return payload.next_hours.slice(0, 4);
  }
  if (Array.isArray(payload.slots) && payload.slots.length >= 4) {
    const slots = payload.slots;
    let curIdx = slots.findIndex((s) => s.is_current);
    if (curIdx < 0) curIdx = 0;
    return [0, 2, 4, 6].map((offset, idx) => {
      const s = slots[(curIdx + offset) % slots.length];
      const isNow = idx === 0;
      return {
        label: isNow ? 'Now' : shortSlotLabel(s.label),
        temp: isNow ? currentTemp : s.temp,
        rain_prob: s.has_rain ? 50 : 0,
        weather_code: isNow ? payload.weather_code : s.has_rain ? 61 : 0,
        is_day: isNow ? isDay : Boolean(s.is_daylight),
        is_now: isNow,
      };
    });
  }
  return [];
}

function renderRangeFallback(minT, maxT, currentTemp) {
  const span = maxT - minT;
  const pct = span > 0 ? Math.max(0, Math.min(1, (currentTemp - minT) / span)) : 0.5;
  return el('div', { class: 'weather-range weather-num' }, [
    el('span', { class: 'shrink-0', text: `${minT}°` }),
    el('div', { class: 'weather-range-track', 'aria-hidden': 'true' }, [
      el('div', { class: 'weather-range-fill' }),
      el('div', {
        class: 'weather-range-dot',
        styleVars: { '--weather-dot-pos': `${(pct * 100).toFixed(1)}%` },
      }),
    ]),
    el('span', { class: 'shrink-0', text: `${maxT}°` }),
  ]);
}

export function renderWeather(container, widget, payload) {
  if (!payload) return;
  const unitSymbol = payload.unit_symbol || '°C';
  const currentTemp = typeof payload.current_temp === 'number' ? payload.current_temp : 0;
  const feelsLike = typeof payload.feels_like === 'number' ? payload.feels_like : currentTemp;
  const minT = typeof payload.min_temp === 'number' ? Math.min(payload.min_temp, currentTemp) : currentTemp;
  const maxT = typeof payload.max_temp === 'number' ? Math.max(payload.max_temp, currentTemp) : currentTemp;
  const isDay = typeof payload.is_day === 'boolean' ? payload.is_day : true;
  const condition = payload.condition || 'Weather';
  const showFeelsDelta = Math.abs(feelsLike - currentTemp) >= 3;

  // Top row — matches Clock's calm Glance hierarchy (size-h1 / size-base)
  const heroMain = el(
    'div',
    {
      class: 'weather-hero-main',
      title: `Feels like ${feelsLike}${unitSymbol}`,
    },
    [
      el('span', { class: 'weather-hero-icon' }, [
        svgIcon('0 0 24 24', weatherIconPaths(payload.weather_code, isDay), 18),
      ]),
      el('span', {
        class: 'weather-temp color-highlight weather-nowrap',
        text: `${currentTemp}${unitSymbol}`,
      }),
      showFeelsDelta
        ? el('span', {
            class: 'weather-feels weather-num weather-nowrap',
            text: `~${feelsLike}°`,
          })
        : null,
    ],
  );

  const hiLo = el('span', {
    class: 'weather-hilo weather-num weather-nowrap shrink-0',
    text: `${minT}° / ${maxT}°`,
    title: `Low ${minT}${unitSymbol} · High ${maxT}${unitSymbol}`,
  });

  const topRow = el('div', { class: 'weather-row' }, [heroMain, hiLo]);

  // Second row — condition on left, subtle wind (or rain) on right
  let statChip;
  if (typeof payload.wind_speed === 'number') {
    const windUnit = payload.wind_unit || 'km/h';
    statChip = el(
      'span',
      {
        class: 'weather-stat weather-num shrink-0',
        title: `Wind ${payload.wind_speed} ${windUnit}`,
      },
      [
        el('span', { class: 'weather-stat-icon' }, [
          svgIcon('0 0 24 24', WIND_ICON_PATHS, 14),
        ]),
        el('span', { text: `${payload.wind_speed} ${windUnit}` }),
      ],
    );
  } else {
    const rainProb = typeof payload.rain_peak_prob === 'number' ? payload.rain_peak_prob : 0;
    const isWet = rainProb >= 25;
    statChip = el(
      'span',
      {
        class: isWet ? 'weather-stat weather-rain-accent weather-num shrink-0' : 'weather-stat weather-num shrink-0',
        title: `Peak rain chance ${rainProb}%`,
      },
      [
        el('span', { class: 'weather-stat-icon' }, [
          svgIcon('0 0 24 24', UMBRELLA_ICON_PATHS, 14),
        ]),
        el('span', { text: `${rainProb}%` }),
      ],
    );
  }

  const condRow = el('div', { class: 'weather-cond-row' }, [
    el('span', {
      class: 'weather-cond text-truncate',
      text: condition,
      title: condition,
    }),
    statChip,
  ]);

  // Bottom 4-step hourly row — borderless, neutral icons, rain % row ONLY when wet
  const hourly = resolveHourlySlots(payload, currentTemp, isDay);
  const children = [topRow, condRow];

  if (hourly.length >= 2) {
    const anyRain = hourly.some((s) => (typeof s.rain_prob === 'number' ? s.rain_prob : 0) >= 20);
    const cols = hourly.map((slot) => {
      const rainProb = typeof slot.rain_prob === 'number' ? slot.rain_prob : 0;
      const showRain = rainProb >= 20;
      const tip = showRain
        ? `${slot.label} · ${slot.temp}${unitSymbol} · ${rainProb}% rain`
        : `${slot.label} · ${slot.temp}${unitSymbol}`;
      const colChildren = [
        el('span', { class: 'weather-hour-time weather-num', text: slot.label }),
        el('span', { class: 'weather-hour-icon' }, [
          svgIcon('0 0 24 24', weatherIconPaths(slot.weather_code, slot.is_day), 16),
        ]),
        el('span', { class: 'weather-hour-temp weather-num', text: `${slot.temp}°` }),
      ];
      if (anyRain) {
        colChildren.push(
          el('span', {
            class: 'weather-hour-rain weather-num',
            text: showRain ? `${rainProb}%` : '',
          }),
        );
      }
      return el(
        'div',
        {
          class: slot.is_now ? 'weather-hour is-now' : 'weather-hour',
          title: tip,
        },
        colChildren,
      );
    });
    children.push(el('hr', { class: 'margin-block-10' }));
    children.push(el('div', { class: 'weather-hours' }, cols));
  } else {
    children.push(renderRangeFallback(minT, maxT, currentTemp));
  }

  container.replaceChildren(el('div', { class: 'weather' }, children));
}

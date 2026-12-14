import { el, svgIcon } from '../utils.js';

function weatherIconPaths(code, isDay = true) {
  // Clear / mainly clear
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
  // Partly cloudy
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
  // Fog
  if (code === 45 || code === 48) {
    return [
      'M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242',
      'M7 18h10',
      'M9 21h6',
    ];
  }
  // Snow
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return [
      'M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242',
      'M8 19h.01',
      'M12 21h.01',
      'M16 19h.01',
    ];
  }
  // Thunderstorm
  if (code >= 95) {
    return [
      'M6 16.326A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 .5 8.973',
      'M13 12l-3 5h4l-3 5',
    ];
  }
  // Drizzle / Rain / Showers
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return [
      'M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242',
      'M8 19v2',
      'M12 19v2',
      'M16 19v2',
    ];
  }
  // Overcast / default cloud
  return ['M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z'];
}

export function renderWeather(container, widget, payload) {
  if (!payload) return;
  const cfg = widget.config || {};
  const unitSymbol = payload.unit_symbol || '°C';
  const currentTemp = typeof payload.current_temp === 'number' ? payload.current_temp : 0;
  const feelsLike = typeof payload.feels_like === 'number' ? payload.feels_like : currentTemp;
  const minT = typeof payload.min_temp === 'number' ? Math.min(payload.min_temp, currentTemp) : currentTemp;
  const maxT = typeof payload.max_temp === 'number' ? Math.max(payload.max_temp, currentTemp) : currentTemp;
  const isDay = typeof payload.is_day === 'boolean' ? payload.is_day : true;

  const span = maxT - minT;
  const pct = span > 0 ? Math.max(0, Math.min(1, (currentTemp - minT) / span)) : 0.5;
  const dotLeft = `${(pct * 100).toFixed(1)}%`;

  // Top row (Clock-style left/right split & exact Clock text contrast)
  const tempEl = el('div', {
    class: 'weather-temp color-highlight',
    text: `${currentTemp}${unitSymbol}`,
  });
  const condEl = el('div', {
    text: payload.condition || 'Weather',
  });

  const iconEl = el('div', { class: 'weather-icon' }, [
    svgIcon('0 0 24 24', weatherIconPaths(payload.weather_code, isDay), 20),
  ]);
  const feelsEl = el('div', {
    class: 'weather-num',
    text: `Feels ${feelsLike}°`,
  });

  const topRow = el('div', { class: 'flex justify-between items-center gap-10' }, [
    el('div', { class: 'min-width-0' }, [tempEl, condEl]),
    el('div', { class: 'weather-top-right shrink-0' }, [iconEl, feelsEl]),
  ]);

  // Daily range bar with current temperature position
  const rangeRow = el('div', { class: 'weather-range weather-num' }, [
    el('span', { class: 'size-h5', text: `${minT}°` }),
    el('div', { class: 'weather-range-track', 'aria-hidden': 'true' }, [
      el('div', { class: 'weather-range-fill' }),
      el('div', {
        class: 'weather-range-dot',
        styleVars: { '--weather-dot-pos': dotLeft },
      }),
    ]),
    el('span', { class: 'size-h5', text: `${maxT}°` }),
  ]);

  // Compact Clock-style telemetry rows
  const rows = [];

  // Rain row (supports new rain_peak_prob + fallback to older cached slots)
  let rainText = '0%';
  let hasRainChance = false;
  if (typeof payload.rain_peak_prob === 'number') {
    if (payload.rain_peak_prob > 0 && payload.rain_peak_label) {
      rainText = `${payload.rain_peak_prob}% · ${payload.rain_peak_label}`;
      hasRainChance = payload.rain_peak_prob >= 25;
    } else {
      rainText = `${payload.rain_peak_prob}%`;
    }
  } else if (Array.isArray(payload.slots)) {
    const rainySlot = payload.slots.find((s) => s.has_rain);
    if (rainySlot) {
      rainText = `Likely · ${rainySlot.label}`;
      hasRainChance = true;
    }
  }

  rows.push(
    el('li', { class: 'flex justify-between items-center gap-10' }, [
      el('span', { text: 'Rain' }),
      el('span', {
        class: hasRainChance ? 'weather-rain-accent weather-num' : 'color-highlight weather-num',
        text: rainText,
      }),
    ]),
  );

  // Daylight row
  if (payload.sunrise && payload.sunset) {
    rows.push(
      el('li', { class: 'flex justify-between items-center gap-10' }, [
        el('span', { text: 'Daylight' }),
        el('span', {
          class: 'color-highlight weather-num',
          text: `${payload.sunrise} – ${payload.sunset}`,
        }),
      ]),
    );
  }

  // Location row
  if (!cfg['hide-location'] && payload.location) {
    rows.push(
      el('li', { class: 'flex justify-between items-center gap-10' }, [
        el('span', { class: 'shrink-0', text: 'Location' }),
        el('span', {
          class: 'color-highlight text-truncate',
          text: payload.location,
          title: payload.location,
        }),
      ]),
    );
  }

  const children = [topRow, rangeRow];
  if (rows.length > 0) {
    children.push(el('hr', { class: 'margin-block-10' }));
    children.push(el('ul', { class: 'list list-gap-4 weather-meta' }, rows));
  }

  container.replaceChildren(el('div', { class: 'weather' }, children));
}

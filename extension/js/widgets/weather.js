import { el } from '../utils.js';

export function renderWeather(container, widget, payload) {
  if (!payload) return;
  const cfg = widget.config || {};
  const slots = Array.isArray(payload.slots) ? payload.slots : [];
  const minT = typeof payload.min_temp === 'number' ? payload.min_temp : 0;
  const maxT = typeof payload.max_temp === 'number' ? payload.max_temp : 25;
  const span = Math.max(1, maxT - minT);

  const conditionEl = el('div', {
    class: 'size-h2 color-highlight text-center',
    text: payload.condition || 'Weather',
  });
  const feelsEl = el('div', {
    class: 'size-h4 text-center',
    text: `Feels like ${payload.feels_like}${payload.unit_symbol || '°C'}`,
  });

  const columnsEl = el('div', {
    class: 'weather-columns flex margin-top-15 justify-center',
    role: 'list',
    'aria-label': 'Hourly forecast',
  });

  for (const slot of slots) {
    const heightRatio =
      typeof slot.bar_height === 'number'
        ? slot.bar_height
        : Math.max(0, Math.min(1, (slot.temp - minT) / span));

    const colClasses = ['weather-column'];
    if (slot.is_current) colClasses.push('weather-column-current');

    const slotChildren = [];

    if (slot.is_daylight) {
      const dlClasses = ['weather-column-daylight'];
      if (slot.is_sunrise) dlClasses.push('weather-column-daylight-sunrise');
      if (slot.is_sunset) dlClasses.push('weather-column-daylight-sunset');
      slotChildren.push(el('div', { class: dlClasses.join(' ') }));
    }

    if (slot.has_rain) {
      slotChildren.push(el('div', { class: 'weather-column-rain' }));
    }

    const isNeg = slot.temp < 0;
    slotChildren.push(
      el('div', {
        class: isNeg ? 'weather-column-value weather-column-value-negative' : 'weather-column-value',
        text: String(Math.abs(slot.temp)),
      }),
      el('div', {
        class: 'weather-bar',
        styleVars: { '--weather-bar-height': heightRatio.toFixed(2) },
      }),
      el('div', { class: 'weather-column-time', text: slot.label }),
    );

    columnsEl.appendChild(
      el(
        'div',
        {
          class: colClasses.join(' '),
          role: 'listitem',
          tabindex: '0',
          'aria-label': `${slot.label}: ${slot.temp}${payload.unit_symbol || '°'}`,
        },
        slotChildren,
      ),
    );
  }

  const children = [conditionEl, feelsEl, columnsEl];

  if (!cfg['hide-location'] && payload.location) {
    children.push(
      el('div', { class: 'flex items-center justify-center margin-top-15 gap-7 size-h5' }, [
        el('div', { class: 'location-icon', 'aria-hidden': 'true' }),
        el('div', { class: 'text-truncate', text: payload.location }),
      ]),
    );
  }

  container.replaceChildren(el('div', { class: 'widget-small-content-bounds' }, children));
}

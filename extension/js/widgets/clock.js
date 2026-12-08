import { el } from '../utils.js';

function createOffsetFormatter(timeZone) {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
  } catch {
    return null;
  }
}

function createTimeFormatter(hour12, timeZone) {
  const opts = {
    hour: '2-digit',
    minute: '2-digit',
    hour12,
  };
  if (timeZone) opts.timeZone = timeZone;
  try {
    return new Intl.DateTimeFormat(hour12 ? 'en-US' : 'en-GB', opts);
  } catch {
    return null;
  }
}

function getTimezoneOffsetMinutes(date, offsetFormatter) {
  if (!offsetFormatter) return -date.getTimezoneOffset();
  try {
    const parts = offsetFormatter.formatToParts(date);
    const map = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = Number(p.value);
    }
    const asUtc = Date.UTC(map.year, map.month - 1, map.day, map.hour, map.minute, map.second);
    return Math.round((asUtc - date.getTime()) / 60000);
  } catch {
    return -date.getTimezoneOffset();
  }
}

function formatOffsetDiff(date, offsetFormatter) {
  const localOffset = -date.getTimezoneOffset();
  const targetOffset = getTimezoneOffsetMinutes(date, offsetFormatter);
  const diffMinutes = targetOffset - localOffset;
  if (diffMinutes === 0) return '+0h';
  const sign = diffMinutes > 0 ? '+' : '-';
  const abs = Math.abs(diffMinutes);
  const hours = Math.floor(abs / 60);
  const mins = abs % 60;
  return mins === 0 ? `${sign}${hours}h` : `${sign}${hours}h${mins}m`;
}

export function renderClock(container, widget) {
  const cfg = widget.config || {};
  const hour12 = cfg['hour-format'] === '12h';
  const timezones = Array.isArray(cfg.timezones) ? cfg.timezones : [];

  const monthFmt = new Intl.DateTimeFormat('en-US', { month: 'long' });
  const weekdayFmt = new Intl.DateTimeFormat('en-US', { weekday: 'long' });
  const mainTimeFmt = createTimeFormatter(hour12, null);

  const dateMainEl = el('div', { class: 'color-highlight size-h1' });
  const yearEl = el('div');
  const timeMainEl = el('div', { class: 'clock-time size-h1' });
  const weekdayEl = el('div');

  const topRow = el('div', { class: 'flex justify-between items-center' }, [
    el('div', {}, [dateMainEl, yearEl]),
    el('div', { class: 'text-right' }, [timeMainEl, weekdayEl]),
  ]);

  const tzEntries = [];
  const children = [topRow];

  if (timezones.length > 0) {
    children.push(el('hr', { class: 'margin-block-10' }));
    const list = el('ul', { class: 'list list-gap-4' });
    for (const tz of timezones) {
      const labelText = tz.label || tz.timezone;
      const diffEl = el('div', { class: 'color-subdue' });
      const timeEl = el('div', { class: 'size-h4 clock-time shrink-0 text-right' });
      const row = el('li', { class: 'flex items-center gap-15' }, [
        el('div', { class: 'grow min-width-0' }, [
          el('div', { class: 'text-truncate', text: labelText, title: tz.timezone }),
        ]),
        diffEl,
        timeEl,
      ]);
      list.appendChild(row);
      tzEntries.push({
        timezone: tz.timezone,
        diffEl,
        timeEl,
        timeFmt: createTimeFormatter(hour12, tz.timezone),
        offsetFmt: createOffsetFormatter(tz.timezone),
      });
    }
    children.push(list);
  }

  container.replaceChildren(el('div', { class: 'clock' }, children));

  let lastMinuteKey = -1;
  let lastDayKey = -1;
  let timeoutId = null;

  function update() {
    const now = new Date();
    const minuteKey = Math.floor(now.getTime() / 60000);
    if (minuteKey === lastMinuteKey) return;
    lastMinuteKey = minuteKey;

    const dayKey = now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate();
    if (dayKey !== lastDayKey) {
      lastDayKey = dayKey;
      dateMainEl.textContent = `${now.getDate()} ${monthFmt.format(now)}`;
      yearEl.textContent = String(now.getFullYear());
      weekdayEl.textContent = weekdayFmt.format(now);
    }

    timeMainEl.textContent = mainTimeFmt ? mainTimeFmt.format(now) : '--:--';

    for (const entry of tzEntries) {
      entry.diffEl.textContent = formatOffsetDiff(now, entry.offsetFmt);
      entry.timeEl.textContent = entry.timeFmt ? entry.timeFmt.format(now) : '--:--';
    }
  }

  function clearScheduled() {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
  }

  function scheduleNextTick() {
    clearScheduled();
    if (document.hidden) return;
    const msUntilNextMinute = 60_000 - (Date.now() % 60_000) + 50;
    timeoutId = setTimeout(() => {
      update();
      scheduleNextTick();
    }, msUntilNextMinute);
  }

  function onVisibilityChange() {
    if (document.hidden) {
      clearScheduled();
    } else {
      update();
      scheduleNextTick();
    }
  }

  update();
  scheduleNextTick();
  document.addEventListener('visibilitychange', onVisibilityChange);

  return () => {
    clearScheduled();
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };
}

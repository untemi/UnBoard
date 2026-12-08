import { el, svgIcon } from '../utils.js';

const WEEKDAYS_MON = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const WEEKDAYS_SUN = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTH_FORMATTER = new Intl.DateTimeFormat('en-US', { month: 'long' });

export function renderCalendar(container, widget) {
  const cfg = widget.config || {};
  const startSunday = (cfg['first-day-of-week'] || 'monday').toLowerCase() === 'sunday';
  const weekdays = startSunday ? WEEKDAYS_SUN : WEEKDAYS_MON;

  const today = new Date();
  let viewYear = today.getFullYear();
  let viewMonth = today.getMonth();

  const monthLabelEl = el('div', { class: 'size-h2 color-highlight' });
  const monthNumBtn = el('button', {
    type: 'button',
    class: 'calendar-month-num',
    title: 'Jump to current month',
    on: {
      click: () => {
        const now = new Date();
        viewYear = now.getFullYear();
        viewMonth = now.getMonth();
        draw();
      },
    },
  });

  const prevBtn = el(
    'button',
    {
      type: 'button',
      class: 'calendar-header-button',
      'aria-label': 'Previous month',
      on: {
        click: () => {
          viewMonth -= 1;
          if (viewMonth < 0) {
            viewMonth = 11;
            viewYear -= 1;
          }
          draw();
        },
      },
    },
    [svgIcon('0 0 24 24', ['M15.75 19.5 8.25 12l7.5-7.5'], 14)],
  );

  const nextBtn = el(
    'button',
    {
      type: 'button',
      class: 'calendar-header-button',
      'aria-label': 'Next month',
      on: {
        click: () => {
          viewMonth += 1;
          if (viewMonth > 11) {
            viewMonth = 0;
            viewYear += 1;
          }
          draw();
        },
      },
    },
    [svgIcon('0 0 24 24', ['m8.25 4.5 7.5 7.5-7.5 7.5'], 14)],
  );

  const header = el('div', { class: 'calendar-header' }, [
    monthLabelEl,
    el('div', { class: 'flex items-center gap-7' }, [prevBtn, monthNumBtn, nextBtn]),
  ]);

  const grid = el('div', { class: 'calendar-dates', role: 'grid' });
  const inner = el('div', { class: 'widget-small-content-bounds' }, [
    el('div', { class: 'calendar' }, [header, grid]),
  ]);
  container.replaceChildren(inner);

  function draw() {
    const now = new Date();
    const monthName = MONTH_FORMATTER.format(new Date(viewYear, viewMonth, 1));
    monthLabelEl.textContent = `${monthName} ${viewYear}`;
    monthNumBtn.textContent = String(viewMonth + 1);
    monthNumBtn.setAttribute('aria-label', `Month ${viewMonth + 1}, click to jump to today`);

    const cells = weekdays.map((d) => el('div', { class: 'calendar-weekday', text: d }));

    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const jsDow = firstOfMonth.getDay();
    const leadingDays = startSunday ? jsDow : (jsDow + 6) % 7;
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate();

    for (let i = leadingDays - 1; i >= 0; i -= 1) {
      cells.push(el('div', { class: 'calendar-date calendar-spillover-date', text: daysInPrevMonth - i }));
    }

    for (let day = 1; day <= daysInMonth; day += 1) {
      const isToday =
        day === now.getDate() &&
        viewMonth === now.getMonth() &&
        viewYear === now.getFullYear();
      cells.push(
        el('div', {
          class: isToday ? 'calendar-date calendar-current-date' : 'calendar-date',
          text: day,
          'aria-current': isToday ? 'date' : undefined,
        }),
      );
    }

    const totalCells = leadingDays + daysInMonth;
    const trailingDays = 42 - totalCells;
    for (let nextDay = 1; nextDay <= trailingDays; nextDay += 1) {
      cells.push(el('div', { class: 'calendar-date calendar-spillover-date', text: nextDay }));
    }

    grid.replaceChildren(...cells);
  }

  draw();
}

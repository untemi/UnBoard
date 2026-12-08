import { el, formatRelativeTime, safeHref, svgIcon } from '../utils.js';

export function renderReleases(container, widget, payload) {
  if (!payload) return;
  const cfg = widget.config || {};
  const collapseAfter = typeof cfg['collapse-after'] === 'number' ? cfg['collapse-after'] : 5;
  const releases = Array.isArray(payload.releases) ? payload.releases : [];
  const errors = Array.isArray(payload.errors) ? payload.errors : [];

  if (releases.length === 0) {
    const msg = errors.length > 0 ? errors[0] : 'No releases found.';
    container.replaceChildren(el('p', { class: 'widget-error', text: msg }));
    return;
  }

  let expanded = false;
  const list = el('ul', { class: 'list list-gap-10 collapsible-container' });

  releases.forEach((rel, idx) => {
    const relTime = formatRelativeTime(rel.published_at);
    const meta = [];
    if (relTime) meta.push(el('li', { text: relTime }));
    if (rel.tag) meta.push(el('li', { text: rel.tag }));

    const li = el(
      'li',
      { class: idx >= collapseAfter && collapseAfter > 0 ? 'collapsible-item' : undefined },
      [
        el('div', { class: 'flex items-center gap-10' }, [
          el('a', {
            class: 'size-h4 block text-truncate color-primary-if-not-visited',
            href: safeHref(rel.url),
            target: '_blank',
            rel: 'noreferrer',
            text: rel.repo,
          }),
        ]),
        el('ul', { class: 'list-horizontal-text' }, meta),
      ],
    );

    list.appendChild(li);
  });

  const nodes = [list];

  if (collapseAfter > 0 && releases.length > collapseAfter) {
    const labelSpan = el('span', { text: 'Show more' });
    const chevronSpan = el('span', { class: 'expand-toggle-button-icon' }, [
      svgIcon('0 0 24 24', ['m6 9 6 6 6-6'], 13),
    ]);

    const toggleBtn = el(
      'button',
      {
        type: 'button',
        class: 'expand-toggle-button',
        'aria-expanded': 'false',
        on: {
          click: () => {
            expanded = !expanded;
            list.classList.toggle('container-expanded', expanded);
            toggleBtn.classList.toggle('container-expanded', expanded);
            toggleBtn.setAttribute('aria-expanded', String(expanded));
            labelSpan.textContent = expanded ? 'Show less' : 'Show more';
          },
        },
      },
      [labelSpan, chevronSpan],
    );
    nodes.push(toggleBtn);
  }

  container.replaceChildren(...nodes);
}

import { isItemRead, isWidgetHideRead, markItemRead } from '../api.js';
import { el, formatRelativeTime, safeHref, svgIcon } from '../utils.js';

const rssVisibilityUpdaters = new WeakMap();

export function refreshRssVisibility(container) {
  const fn = rssVisibilityUpdaters.get(container);
  if (typeof fn === 'function') fn();
}

export function renderRss(container, widget, payload) {
  if (!payload) return;
  const cfg = widget.config || {};
  const collapseAfter = typeof cfg['collapse-after'] === 'number' ? cfg['collapse-after'] : 5;
  const items = Array.isArray(payload.items) ? payload.items : [];
  const errors = Array.isArray(payload.errors) ? payload.errors : [];

  if (items.length === 0) {
    rssVisibilityUpdaters.delete(container);
    const msg = errors.length > 0 ? errors[0] : 'No items found.';
    container.replaceChildren(el('p', { class: 'widget-error', text: msg }));
    return;
  }

  let expanded = false;
  const list = el('ul', { class: 'list rss-list list-gap-14 collapsible-container' });
  const itemNodes = [];

  const emptyNotice = el('p', {
    class: 'rss-empty color-subdue size-h5',
    text: 'All items read.',
    hidden: true,
  });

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
      hidden: true,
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

  function applyVisibility() {
    const hideRead = isWidgetHideRead(widget.id);
    let visibleCount = 0;

    for (const li of itemNodes) {
      const hiddenByRead = hideRead && li.classList.contains('rss-item-read');
      li.classList.toggle('rss-item-hidden', hiddenByRead);
      if (hiddenByRead) {
        li.classList.remove('collapsible-item');
      } else {
        li.classList.toggle('collapsible-item', collapseAfter > 0 && visibleCount >= collapseAfter);
        visibleCount += 1;
      }
    }

    const canCollapse = collapseAfter > 0 && visibleCount > collapseAfter;
    toggleBtn.hidden = !canCollapse;
    if (!canCollapse && expanded) {
      expanded = false;
      list.classList.remove('container-expanded');
      toggleBtn.classList.remove('container-expanded');
      toggleBtn.setAttribute('aria-expanded', 'false');
      labelSpan.textContent = 'Show more';
    }

    const allHidden = hideRead && visibleCount === 0;
    list.hidden = allHidden;
    emptyNotice.hidden = !allHidden;
  }

  for (const item of items) {
    const href = safeHref(item.link);
    const isMagnet = href.toLowerCase().startsWith('magnet:');
    const relTime = formatRelativeTime(item.published_at);
    const alreadyRead = href !== '#' && isItemRead(href);

    const metaItems = [];
    if (relTime) {
      metaItems.push(el('li', { text: relTime }));
    }
    if (item.feed_title) {
      const feedHref = safeHref(item.feed_url);
      const sourceNode =
        feedHref !== '#'
          ? el('a', {
              class: 'block text-truncate',
              href: feedHref,
              target: '_blank',
              rel: 'noreferrer',
              text: item.feed_title,
            })
          : el('span', { class: 'block text-truncate', text: item.feed_title });
      metaItems.push(el('li', { class: 'min-width-0' }, [sourceNode]));
    }

    const li = el('li', {
      class: alreadyRead ? 'rss-item-read' : undefined,
      dataset: href !== '#' ? { rssUrl: href } : undefined,
    });

    function onOpenItem() {
      if (href === '#') return;
      li.classList.add('rss-item-read');
      applyVisibility();
      markItemRead(href);
    }

    const titleLink = el('a', {
      class: 'title size-title-dynamic color-primary-if-not-visited',
      href,
      target: isMagnet ? undefined : '_blank',
      rel: isMagnet ? undefined : 'noreferrer',
      text: item.title,
      on: {
        click: onOpenItem,
        auxclick: (ev) => {
          if (ev.button === 1) onOpenItem();
        },
      },
    });

    li.append(titleLink, el('ul', { class: 'list-horizontal-text flex-nowrap' }, metaItems));
    list.appendChild(li);
    itemNodes.push(li);
  }

  rssVisibilityUpdaters.set(container, applyVisibility);
  applyVisibility();

  container.replaceChildren(list, emptyNotice, toggleBtn);
}

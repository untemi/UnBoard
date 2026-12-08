import { el, formatRelativeTime, safeHref } from '../utils.js';

export function renderVideos(container, widget, payload) {
  if (!payload) return;
  const videos = Array.isArray(payload.videos) ? payload.videos : [];
  const errors = Array.isArray(payload.errors) ? payload.errors : [];

  if (videos.length === 0) {
    const msg = errors.length > 0 ? errors[0] : 'No videos found.';
    container.replaceChildren(el('p', { class: 'widget-error', text: msg }));
    return;
  }

  const grid = el('div', { class: 'videos-grid' });
  for (const video of videos) {
    const relTime = formatRelativeTime(video.published_at);
    const meta = [];
    if (video.channel) meta.push(el('li', { text: video.channel }));
    if (relTime) meta.push(el('li', { text: relTime }));

    const card = el(
      'a',
      {
        class: 'video-card',
        href: safeHref(video.url),
        target: '_blank',
        rel: 'noreferrer',
      },
      [
        video.thumbnail
          ? el('img', {
              class: 'video-thumb',
              src: video.thumbnail,
              alt: '',
              width: 320,
              height: 180,
              loading: 'lazy',
              decoding: 'async',
            })
          : null,
        el('span', { class: 'video-title size-h4 color-primary-if-not-visited', text: video.title }),
        el('ul', { class: 'list-horizontal-text size-h5' }, meta),
      ],
    );
    grid.appendChild(card);
  }

  container.replaceChildren(grid);
}

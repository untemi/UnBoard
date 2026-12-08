import { el } from '../utils.js';

const registry = new Map();

/**
 * Register a modular widget renderer.
 * Renderer signature: (container, widgetMeta, data) => optional cleanup fn
 */
export function registerWidget(type, renderer) {
  registry.set(type, renderer);
}

export function getWidgetRenderer(type) {
  return registry.get(type) || renderUnknownWidget;
}

function renderUnknownWidget(container, widget) {
  container.replaceChildren(
    el('p', { class: 'widget-error', text: `Unsupported widget type: ${widget.type}` }),
  );
}

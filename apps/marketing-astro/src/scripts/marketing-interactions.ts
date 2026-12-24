import { animate, inView } from 'motion';

function normalize(text: string): string {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
}

const storefront = document.querySelector<HTMLElement>('[data-artisys-marketing="p2-p3"]');
if (storefront) {
  const search = document.querySelector<HTMLInputElement>('#catalog-search');
  const filterButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-catalog-filter]'));
  const cards = Array.from(document.querySelectorAll<HTMLElement>('[data-catalog-item]'));
  const count = document.querySelector<HTMLOutputElement>('#catalog-count');
  const empty = document.querySelector<HTMLElement>('#catalog-empty');
  let category = 'Todos';

  function filterCatalog(): void {
    const term = normalize(search?.value || '');
    let visible = 0;
    for (const card of cards) {
      const matchesCategory = category === 'Todos' || card.dataset.category === category;
      const matchesSearch = !term || normalize(card.textContent || '').includes(term);
      card.hidden = !(matchesCategory && matchesSearch);
      if (!card.hidden) visible++;
    }
    if (count) count.textContent = visible === 1 ? '1 sistema' : String(visible) + ' sistemas';
    if (empty) empty.hidden = visible !== 0;
  }

  search?.addEventListener('input', filterCatalog);
  for (const button of filterButtons) {
    button.addEventListener('click', () => {
      category = button.dataset.value || 'Todos';
      for (const filter of filterButtons) filter.setAttribute('aria-pressed', String(filter === button));
      filterCatalog();
    });
  }

  // Content remains visible without JS. Animation is only progressive enhancement.
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    inView('[data-as-reveal]', element => {
      animate(element, { opacity: [0.55, 1], transform: ['translateY(12px)', 'translateY(0px)'] }, { duration: .52, ease: 'easeOut' });
    }, { margin: '0px 0px -7% 0px' });
  }
}

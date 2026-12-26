const fold = (s: string) => s.toLocaleLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/…/g, '');
/** Yazılan her sözcük komutta ya da menü adında geçmeli; başta geçen önce gelir. */
export function match<C extends { label?: string; group: string; disabled?: boolean }>(list: C[], q: string): C[] {
  const w = fold(q).split(/\s+/).filter(Boolean); if (!w.length) return list.filter(c => !c.disabled);
  return list.map((c, i) => { const l = fold(c.label ?? ''), all = l + ' ' + fold(c.group); return { c, i, k: !w.every(x => all.includes(x)) ? -1 : (l.startsWith(w[0]) ? 0 : l.split(/\s+/).some(x => x.startsWith(w[0])) ? 1 : 2) + (c.disabled ? 3 : 0) }; }).filter(x => x.k >= 0).sort((a, b) => a.k - b.k || a.i - b.i).map(x => x.c);
}

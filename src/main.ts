import './style.css';
import catalog from './data/catalog.json';

// ---- データ ------------------------------------------------------------
type Drawer = (typeof catalog.drawers)[number];
type Item = Drawer['items'][number];
type Fact = Item['facts'][number];
const DRAWERS: Drawer[] = catalog.drawers;
const ITEMS: Item[] = DRAWERS.flatMap((d) => d.items);
const drawerById = new Map(DRAWERS.map((d) => [d.id, d]));
const itemById = new Map(ITEMS.map((x) => [x.id, x]));
/** 事実 ID（DWnn.mm.kk、DEC-045）→ 項目。ID のない旧形式の事実は載らない */
const itemByFactId = new Map(ITEMS.flatMap((x) => x.facts.flatMap((f: Fact) => (f.id ? [[f.id, x] as const] : []))));
const drawerOf = (x: Item) => drawerById.get(x.id.slice(0, 4))!;
const cc = (d: Drawer) => `c${(DRAWERS.indexOf(d) % 9) + 1}`;
const FACTS = ITEMS.reduce((n, x) => n + x.facts.length, 0);

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);

// ---- 端末ごとの設定（失敗しても動く） ----------------------------------
const store = {
  get(key: string): string | null {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key: string, v: string) {
    try { localStorage.setItem(key, v); } catch { /* 保存できなくても続行 */ }
  },
};

$('#meta').textContent = `${DRAWERS.length} ドロワー・${ITEMS.length} 項目・${FACTS} 事実${catalog.meta.moduleVersion ? ` ・ v${catalog.meta.moduleVersion}` : ''}`;

let toastTimer = 0;
function toast(msg: string) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove('show'), 1600);
}

// ---- 一覧（ホーム・ドロワーのページ） ----------------------------------
const list = $('#list');
let shownDrawer: string | null | undefined; // 今描いている一覧（null = ホーム、undefined = 未描画）

function renderHome() {
  list.innerHTML = `<div class="wrap">
    ${catalog.definition ? `<p class="lead">${esc(catalog.definition)}</p>` : ''}
    ${catalog.cautions.length ? `<ul class="cautions">${catalog.cautions.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
    <div class="drawers">${DRAWERS.map(
      (d) => `<a class="drawer ${cc(d)}" href="#${d.id}">
        <small><span>${d.id}</span><span>${d.items.length} 項目・${d.items.reduce((n, x) => n + x.facts.length, 0)} 事実</span></small>
        <b>${esc(d.name)}</b>
        <span class="peek">${esc(d.items.map((x) => x.name).join('・'))}</span>
      </a>`,
    ).join('')}</div>
  </div>`;
}

/** 事実の行。ID があればアンカー（#DW01.01.01）にし、末尾に控えめに出す */
const factLi = (f: Fact) =>
  f.id ? `<li id="f-${f.id}">${esc(f.text)} <a class="fid" href="#${f.id}" title="${f.id}">${f.id.slice(-2)}</a></li>` : `<li>${esc(f.text)}</li>`;

function renderDrawer(d: Drawer) {
  list.innerHTML = `<div class="wrap ${cc(d)}">
    <nav class="crumbs"><a href="#">ドロワー一覧</a><span>/</span><span>${d.id}</span></nav>
    <div class="dhead"><span class="gk">${d.id}</span><h1>${esc(d.name)}</h1><span class="count">${d.items.length} 項目</span>
      <button class="chip" data-study="${d.id}" title="このドロワーだけでカード暗記">カードで覚える</button></div>
    ${d.note ? `<p class="dnote">${esc(d.note)}</p>` : ''}
    <nav class="toc" aria-label="項目">${d.items.map((x) => `<a href="#${x.id}">${esc(x.name)}</a>`).join('')}</nav>
    <div class="items">${d.items
      .map(
        (x) => `<article class="item" id="i-${x.id}" data-id="${x.id}">
          <h2>${esc(x.name)} <a href="#${x.id}">${x.id}</a></h2>
          ${x.facts.length ? `<ul>${x.facts.map(factLi).join('')}</ul>` : '<p class="none">（事実はまだない）</p>'}
        </article>`,
      )
      .join('')}</div>
  </div>`;
}

function showList(drawerId: string | null, itemId: string | null, factId: string | null = null) {
  if (shownDrawer !== drawerId) {
    if (drawerId) renderDrawer(drawerById.get(drawerId)!);
    else renderHome();
    shownDrawer = drawerId;
    if (!itemId) $('#view-list .scroller').scrollTop = 0;
  }
  list.querySelectorAll('.selected').forEach((e) => e.classList.remove('selected'));
  if (itemId) {
    document.getElementById(`i-${itemId}`)?.classList.add('selected');
    const el = document.getElementById(factId ? `f-${factId}` : `i-${itemId}`);
    el?.classList.add('selected');
    requestAnimationFrame(() => el?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  }
}

// ---- カード暗記 --------------------------------------------------------
const filtersEl = $('#filters');
const shuffleBox = $<HTMLInputElement>('#shuffle');
const area = $('#card-area');
const selected = new Set<string>(
  (() => {
    try { return (JSON.parse(store.get('ced-deck') ?? '[]') as string[]).filter((id) => drawerById.has(id)); } catch { return []; }
  })(),
);
shuffleBox.checked = store.get('ced-shuffle') !== '0';
let queue: Item[] = [];
let total = 0;
let known = 0;
let flipped = false;

/** 絞り込みが空なら全ドロワー。事実のない項目はカードにしない */
const deckItems = () => ITEMS.filter((x) => x.facts.length && (!selected.size || selected.has(drawerOf(x).id)));

function shuffle<T>(xs: T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function renderFilters() {
  filtersEl.innerHTML =
    `<button class="all" aria-pressed="${!selected.size}" data-filter="">すべて</button>` +
    DRAWERS.map((d) => `<button class="${cc(d)}" aria-pressed="${selected.has(d.id)}" data-filter="${d.id}" title="${d.id}">${esc(d.name)}</button>`).join('');
}
filtersEl.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-filter]');
  if (!b) return;
  const id = b.dataset.filter!;
  if (!id) selected.clear();
  else if (selected.has(id)) selected.delete(id);
  else selected.add(id);
  store.set('ced-deck', JSON.stringify([...selected]));
  renderFilters();
  restart();
});
shuffleBox.addEventListener('change', () => {
  store.set('ced-shuffle', shuffleBox.checked ? '1' : '0');
  restart();
});
$('#btn-restart').addEventListener('click', restart);

function restart() {
  const xs = deckItems();
  queue = shuffleBox.checked ? shuffle(xs) : xs;
  total = xs.length;
  known = 0;
  flipped = false;
  renderCard(true);
}

function renderMeter() {
  const p = total ? (known / total) * 100 : 0;
  $('#meter').innerHTML = `<span>覚えた ${known}/${total}</span><span class="bar-in"><i style="--p:${p}%"></i></span><span>残り ${queue.length}</span>`;
}

function renderCard(enter = false) {
  renderMeter();
  const x = queue[0];
  if (!x) {
    area.innerHTML = total
      ? `<div class="card empty-card"><h2>おしまい</h2><p>${total} 枚すべてを「覚えた」にしました。</p><div class="actions"><button class="btn primary" data-act="restart">最初から</button></div></div>`
      : `<div class="card empty-card"><p>この絞り込みにはカードがありません。</p></div>`;
    return;
  }
  const d = drawerOf(x);
  area.innerHTML = `<div class="card ${cc(d)}${enter ? ' enter' : ''}">
    <span class="tag">${d.id} ${esc(d.name)} <small>${x.id}</small></span>
    <a class="open" href="#${x.id}" title="一覧で開く">一覧で開く</a>
    <h2>${esc(x.name)}</h2>
    ${
      flipped
        ? `<ul class="facts">${x.facts.map((f) => `<li>${esc(f.text)}</li>`).join('')}</ul>
           <div class="actions"><button class="btn" data-act="again"><kbd>←</kbd>もう一度</button><button class="btn primary" data-act="known">覚えた<kbd>→</kbd></button></div>`
        : `<p class="hint">何を思い出せる？（事実 ${x.facts.length} 件）</p>
           <div class="actions"><button class="btn primary" data-act="flip">めくる<kbd>Space</kbd></button></div>`
    }
  </div>`;
}

function act(a: string) {
  if (a === 'restart') return restart();
  if (!queue.length) return;
  if (a === 'flip') { flipped = true; return renderCard(); }
  if (!flipped) return;
  const x = queue.shift()!;
  if (a === 'again') {
    // 少し後ろに戻す（すぐ次には出さない）
    queue.splice(Math.min(queue.length, 3 + Math.floor(Math.random() * 3)), 0, x);
  } else known++;
  flipped = false;
  renderCard(true);
}
area.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (b) act(b.dataset.act!);
});

/** ドロワーのページの「カードで覚える」 */
document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-study]');
  if (!b) return;
  selected.clear();
  selected.add(b.dataset.study!);
  store.set('ced-deck', JSON.stringify([...selected]));
  renderFilters();
  restart();
  location.hash = 'cards';
});

// ---- ルーティング（URL のハッシュ） ------------------------------------
type View = 'list' | 'cards';
let currentView: View = 'list';
let lastListHash = '';

function route() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (h === 'cards') {
    currentView = 'cards';
  } else {
    currentView = 'list';
    const factItem = itemByFactId.get(h);
    const item = factItem ?? itemById.get(h);
    const drawer = item ? drawerOf(item) : drawerById.get(h) ?? null;
    lastListHash = drawer ? h : '';
    showList(drawer?.id ?? null, item?.id ?? null, factItem ? h : null);
    document.title = item ? `${item.name} ・ ${drawer!.name} ・ ドロワー` : drawer ? `${drawer.name} ・ ドロワー` : 'ドロワー';
  }
  $('#view-list').hidden = currentView !== 'list';
  $('#view-cards').hidden = currentView !== 'cards';
  if (currentView === 'cards') document.title = 'カード暗記 ・ ドロワー';
  document.querySelectorAll<HTMLElement>('[data-view]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === currentView)));
}
document.querySelectorAll<HTMLElement>('[data-view]').forEach((b) =>
  b.addEventListener('click', () => {
    const target = b.dataset.view === 'cards' ? 'cards' : lastListHash;
    if (target) location.hash = target;
    else history.pushState(null, '', location.pathname + location.search), route();
  }),
);
window.addEventListener('hashchange', route);
window.addEventListener('popstate', route);

// ---- 検索 --------------------------------------------------------------
type Hit = { href: string; kind: string; label: string; sub: string; score: number };
const norm = (s: string) => s.toLowerCase().normalize('NFKC');
const INDEX: Omit<Hit, 'score'>[] = [
  ...DRAWERS.map((d) => ({ href: d.id, kind: 'ドロワー', label: `${d.id} ${d.name}`, sub: d.items.map((x) => x.name).join('・') })),
  ...ITEMS.map((x) => ({ href: x.id, kind: drawerOf(x).name, label: `${x.id} ${x.name}`, sub: x.facts.map((f) => f.text).join(' ／ ') })),
];
const searchEl = $('#search');
const q = $<HTMLInputElement>('#q');
const results = $('#results');
let hits: Hit[] = [];
let active = 0;
function runSearch() {
  const terms = norm(q.value).split(/\s+/).filter(Boolean);
  if (!terms.length) { hits = []; results.innerHTML = ''; $('#search-count').textContent = ''; return; }
  hits = INDEX.map((h) => {
    const L = norm(h.label), S = norm(h.sub);
    let score = 0;
    for (const t of terms) {
      if (L.includes(t)) score += L.includes(' ' + t) ? 4 : 3;
      else if (S.includes(t)) score += 1;
      else return { ...h, score: 0 };
    }
    return { ...h, score: score + (h.kind === 'ドロワー' ? 1 : 0) };
  })
    .filter((h) => h.score > 0)
    .sort((x, y) => y.score - x.score);
  active = 0;
  $('#search-count').textContent = `${hits.length} 件`;
  const mark = (s: string) => {
    let out = esc(s);
    for (const t of terms) out = out.replace(new RegExp(esc(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), (m) => `<mark>${m}</mark>`);
    return out;
  };
  // 事実で当たったときは、当たった事実を見せる
  const subOf = (h: Hit) => {
    const parts = h.sub.split(' ／ ');
    const hit = parts.find((p) => terms.some((t) => norm(p).includes(t)));
    return hit && parts.length > 1 ? hit : h.sub;
  };
  results.innerHTML =
    hits
      .slice(0, 60)
      .map((h, i) => `<li role="option" data-i="${i}" class="${i === 0 ? 'active' : ''}"><span class="kind">${esc(h.kind)}</span><b>${mark(h.label)}</b><span class="sub">${mark(subOf(h))}</span></li>`)
      .join('') || `<li class="empty">見つかりません</li>`;
}
function setActive(i: number) {
  const items = results.querySelectorAll('li[data-i]');
  if (!items.length) return;
  active = (i + items.length) % items.length;
  items.forEach((li, k) => li.classList.toggle('active', k === active));
  items[active].scrollIntoView({ block: 'nearest' });
}
function openSearch() {
  searchEl.hidden = false;
  q.select();
  q.focus();
  runSearch();
}
function closeSearch() {
  q.blur();
  searchEl.hidden = true;
}
function pick(i: number) {
  const h = hits[i];
  if (!h) return;
  closeSearch();
  location.hash = h.href;
}
q.addEventListener('input', runSearch);
q.addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  if (e.key === 'ArrowDown') { e.preventDefault(); setActive(active + 1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); }
  else if (e.key === 'Enter') { e.preventDefault(); pick(active); }
  else if (e.key === 'Escape') { e.preventDefault(); closeSearch(); }
});
results.addEventListener('click', (e) => {
  const li = (e.target as HTMLElement).closest<HTMLElement>('li[data-i]');
  if (li) pick(Number(li.dataset.i));
});
searchEl.addEventListener('click', (e) => { if (e.target === searchEl) closeSearch(); });
$('#btn-search').addEventListener('click', openSearch);

// ---- 明暗 --------------------------------------------------------------
$('#btn-theme').addEventListener('click', () => {
  const root = document.documentElement;
  const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  root.dataset.theme = dark ? 'light' : 'dark';
  store.set('ced-theme', root.dataset.theme);
});

// ---- キーボード --------------------------------------------------------
window.addEventListener('keydown', (e) => {
  if (!searchEl.hidden) return;
  if (e.key === 'k' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); openSearch(); return; }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const tag = (e.target as HTMLElement).tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  const k = e.key;
  if (k === '/') { e.preventDefault(); openSearch(); return; }
  if (currentView !== 'cards') return;
  if (k === ' ' || k === 'Enter') {
    if (tag === 'BUTTON' && k === 'Enter') return; // ボタン自身の Enter に任せる
    e.preventDefault();
    if (!queue.length) act('restart');
    else act(flipped ? 'known' : 'flip');
  } else if (k === 'ArrowRight' && flipped) { e.preventDefault(); act('known'); }
  else if (k === 'ArrowLeft' && flipped) { e.preventDefault(); act('again'); }
});

// ---- 起動 --------------------------------------------------------------
if (!ITEMS.length) toast('項目がまだありません');
renderFilters();
restart();
route();

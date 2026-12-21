import './styles.css';
import { App as CapApp } from '@capacitor/app';
import { splitBasket, type SplitResult } from './split';
import {
  accountsEnabled,
  ApiError,
  askAssistant,
  authErrorKey,
  currentUser,
  fetchMe,
  fetchUsers,
  onUserChange,
  resetPassword,
  setUserStatus,
  signIn,
  signInWithGoogle,
  signOut,
  signUp,
  startAuth,
  type AdminUser,
  type Me,
  type Status,
} from './account';
import { currentPosition, formatKm, nearestBranches, type Nearest, type Point } from './geo';
import { compareBasket, normalizeBarcode, PriceData, rankChains, spread, type Chain, type Meta, type Product } from './data';
import { israeliDate, lang, setLang, shekel, t, type Key, type Lang } from './i18n';
import { icon } from './icons';
import { isNative, scanNative, scanWithCamera } from './scanner';
import { Store, type ShoppingList, type Theme } from './store';
import { APK_URL, APP_VERSION, BUILD, checkForUpdate, type RemoteVersion } from './update';

const data = new PriceData();
const store = new Store();
const root = document.getElementById('app') as HTMLElement;

let meta: Meta | null = null;
let update: RemoteVersion | null = null;
let stopCamera: (() => void) | null = null;
let toastTimer = 0;
/** Where a scan or a search result should go: a product page, or into a list. */
let scanTarget: { listId: string } | null = null;
let tourStep = -1;
/** Where the phone is, kept in memory only. */
let here: Point | null = null;
let locating = false;

// ---------- helpers ----------

function esc(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

function itemsText(n: number): string {
  return n === 1 ? t('item1') : t('items', { n });
}

function chainName(chain: Chain): string {
  return lang() === 'he' ? chain.he : chain.en;
}

function chainById(id: string): Chain | undefined {
  return meta?.chains.find((c) => c.id === id);
}

function go(hash: string): void {
  if (location.hash === hash) render();
  else location.hash = hash;
}

function toast(message: string): void {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'status');
    document.body.append(el);
  }
  el.textContent = message;
  el.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el?.classList.remove('show'), 2600);
}

function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}

function detectLang(): Lang {
  const saved = store.settings.lang;
  if (saved) return saved;
  return navigator.language?.toLowerCase().startsWith('en') ? 'en' : 'he';
}

// ---------- shell ----------

function header(title?: string, backHash?: string): string {
  const brand = `<span class="brand">${lang() === 'he' ? 'סל <b>חכם</b>' : 'Smart <b>Basket</b>'}</span>`;
  const back = backHash ? `<a class="icon-btn back" href="${backHash}" aria-label="${t('back')}">${icon('chevron')}</a>` : '';
  const heading = title ? `<h1 class="title">${esc(title)}</h1>` : brand;
  const banner = update
    ? `<div class="update" role="status">${icon('refresh', 20)}<span>${t('updateAvailable', { v: update.version })}</span><button class="link" data-action="update">${t('updateNow')}</button></div>`
    : '';
  return `${banner}<header class="top"><div class="top-start">${back}${heading}</div><a class="avatar" href="#/account" aria-label="${t('accountMenu')}">${icon('user', 22)}</a></header>`;
}

function tabs(active: 'scan' | 'lists' | 'deals' | ''): string {
  const tab = (id: string, label: Key, ic: string, hash: string) =>
    `<a class="tab${active === id ? ' on' : ''}" href="${hash}"${active === id ? ' aria-current="page"' : ''}><span class="pill">${icon(ic)}</span>${t(label)}</a>`;
  return `<nav class="tabs" aria-label="${t('appName')}">${tab('scan', 'tabScan', 'barcode', '#/')}${tab('lists', 'tabLists', 'list', '#/lists')}${tab('deals', 'tabDeals', 'tag', '#/deals')}</nav>`;
}

function page(body: string, opts: { title?: string; back?: string; tab?: 'scan' | 'lists' | 'deals' | '' } = {}): void {
  root.innerHTML = `<div class="screen">${header(opts.title, opts.back)}<main class="content">${body}</main>${tabs(opts.tab ?? '')}</div>${tourHtml()}`;
}

function errorBox(): string {
  return `<div class="empty"><p>${t('offline')}</p><button class="btn" data-action="retry">${icon('refresh', 20)}${t('retry')}</button></div>`;
}

// ---------- screens ----------

function renderHome(): void {
  const recent = store.recent
    .map((r) => {
      const chain = chainById(r.cheapestChain);
      const sub = [chain ? t('cheapestAt', { chain: chainName(chain) }) : '', r.spread > 0 ? t('upTo', { amount: shekel(r.spread) }) : '']
        .filter(Boolean)
        .join(' · ');
      return `<a class="card row" href="#/product/${r.barcode}"><span class="grow"><strong>${esc(r.name)}</strong><span class="muted small">${esc(sub)}</span></span><strong class="price good">${shekel(r.cheapest)}</strong></a>`;
    })
    .join('');
  const chains = meta ? meta.chains.map(chainName).join(', ') : '';
  page(
    `<h1 class="hero-title">${t('homeTitle')}</h1>
    <button class="scan-hero" data-action="scan">
      <span class="scan-circle">${icon('barcode', 52)}</span>
      <strong>${t('scanButton')}</strong>
      <span class="hint">${chains ? esc(chains) : t('scanHint')}</span>
    </button>
    <form class="search" data-form="search" role="search">
      <label class="field">${icon('search', 22)}<input type="search" name="q" placeholder="${t('searchPlaceholder')}" aria-label="${t('searchLabel')}" autocomplete="off"></label>
    </form>
    <div id="results" class="stack"></div>
    <a class="assistant-entry card row" href="#/assistant">${icon('spark', 24)}<span class="grow"><strong>${t('assistantTitle')}</strong><span class="muted small block">${t('assistantHint')}</span></span>${icon('chevron', 18)}</a>
    <section class="stack"><h2>${t('recent')}</h2>${recent || `<p class="muted">${t('recentEmpty')}</p>`}</section>`,
    { tab: 'scan' },
  );
}

async function renderScan(): Promise<void> {
  root.innerHTML = `<div class="screen camera">
    <header class="top"><a class="icon-btn on-dark" href="${scanTarget ? `#/list/${scanTarget.listId}` : '#/'}" aria-label="${t('close')}">${icon('close', 22)}</a><h1 class="title">${t('scanTitle')}</h1><span class="spacer"></span></header>
    <main class="content center">
      <div class="viewfinder"><video id="video" muted aria-label="${t('scanAim')}"></video><span class="corner tl"></span><span class="corner tr"></span><span class="corner bl"></span><span class="corner br"></span><span class="laser"></span></div>
      <p class="on-dark big" id="scan-msg">${t('scanAim')}</p>
      <form class="manual" data-form="manual">
        <label class="sr-only" for="manual-code">${t('barcodeLabel')}</label>
        <input id="manual-code" name="code" inputmode="numeric" pattern="[0-9]*" placeholder="${t('scanManual')}" autocomplete="off">
        <button class="btn gold" type="submit">${t('show')}</button>
      </form>
    </main></div>`;
  const video = document.getElementById('video') as HTMLVideoElement;
  try {
    stopCamera = await scanWithCamera(video, (code) => handleCode(code));
  } catch {
    const msg = document.getElementById('scan-msg');
    if (msg) msg.textContent = t('cameraBlocked');
    (document.getElementById('manual-code') as HTMLInputElement | null)?.focus();
  }
}

async function renderProduct(code: string): Promise<void> {
  page(`<p class="muted" aria-busy="true">${t('loading')}</p>`, { title: t('productTitle'), back: '#/', tab: 'scan' });
  let product: Product | null;
  try {
    [product] = await Promise.all([data.product(code), ensureMeta()]);
  } catch {
    page(errorBox(), { title: t('productTitle'), back: '#/', tab: 'scan' });
    return;
  }
  if (!product || !meta) {
    page(
      `<div class="empty">${icon('search', 56)}<h2>${t('notFoundTitle')}</h2><p class="muted">${t('notFoundText', { code: esc(code) })}</p><button class="btn" data-action="scan">${icon('barcode', 20)}${t('scanAnother')}</button></div>`,
      { title: t('productTitle'), back: '#/', tab: 'scan' },
    );
    return;
  }
  const rows = rankChains(product, meta.chains);
  const best = rows[0]?.price ? rows[0] : null;
  const gap = spread(product);
  if (best?.price) {
    store.addRecent({ barcode: product.barcode, name: product.name, cheapestChain: best.chain.id, cheapest: best.price[0], spread: gap?.amount ?? 0 });
  }
  const today = israeliDate(meta.generated_at, false);
  const list = rows
    .map(({ chain, price }, i) => {
      if (!price) return `<li class="card row dim"><strong class="grow">${esc(chainName(chain))}</strong><span class="muted">${t('notSold')}</span></li>`;
      const tag = i === 0 && rows.filter((r) => r.price).length > 1 ? `<span class="badge">${t('cheapest')}</span>` : '';
      const notes: string[] = [];
      if (price[1] > price[0]) notes.push(t('range', { low: shekel(price[0]), high: shekel(price[1]) }));
      const updated = israeliDate(chain.updated, false);
      if (updated && updated !== today) notes.push(t('oldPrices', { date: updated }));
      return `<li class="card row${i === 0 && tag ? ' best' : ''}"><span class="grow"><span class="line"><strong>${esc(chainName(chain))}</strong>${tag}</span>${notes.map((n) => `<span class="muted small">${esc(n)}</span>`).join('')}</span><strong class="price">${shekel(price[0])}</strong></li>`;
    })
    .join('');
  page(
    `<section class="card product"><span class="product-icon">${icon('cart', 32)}</span><span class="grow"><h2 class="product-name">${esc(product.name)}</h2><span class="muted small">${esc([product.manufacturer, t('barcode', { code: product.barcode })].filter(Boolean).join(' · '))}</span></span></section>
    ${gap ? `<div class="spread"><span>${t('spread')}</span><strong>${shekel(gap.amount)} (${gap.percent}%)</strong></div>` : ''}
    <ul class="stack plain" aria-label="${t('productTitle')}">${list}</ul>
    <p class="muted small note">${icon('info', 16)}<span>${t('pricesFrom', { date: israeliDate(meta.generated_at) })}</span></p>
    <div class="actions"><button class="btn" data-action="scan">${icon('barcode', 20)}${t('scanAnother')}</button><button class="btn outline" data-action="add-to-list" data-code="${product.barcode}" data-name="${esc(product.name)}">${icon('plus', 20)}${t('addToList')}</button></div>`,
    { title: t('productTitle'), back: '#/', tab: 'scan' },
  );
}

function renderLists(): void {
  const lists = store.lists;
  if (!lists.length) {
    page(
      `<div class="empty"><span class="empty-art">${icon('cart', 60)}</span><h2>${t('emptyListsTitle')}</h2><p class="muted">${t('emptyListsText')}</p><button class="btn wide" data-action="new-list">${icon('plus', 20)}${t('firstList')}</button></div>`,
      { title: t('listsTitle'), tab: 'lists' },
    );
    return;
  }
  const cards = lists
    .map((l) => `<a class="card row" href="#/list/${l.id}"><span class="square">${icon('list', 22)}</span><span class="grow"><strong>${esc(l.name)}</strong><span class="muted small">${itemsText(l.items.reduce((s, i) => s + i.qty, 0))} · ${israeliDate(l.updated, false)}</span></span>${icon('chevron', 18)}</a>`)
    .join('');
  const first = lists.find((l) => l.items.length);
  page(
    `<p class="muted">${t('listsIntro')}</p>${cards}
    <button class="btn dashed" data-action="new-list">${icon('plus', 20)}${t('newList')}</button>
    ${first ? `<a class="btn push" href="#/compare/${first.id}">${icon('scale', 20)}${t('compareList', { list: esc(first.name) })}</a>` : ''}`,
    { title: t('listsTitle'), tab: 'lists' },
  );
}

function renderList(id: string): void {
  const list = store.list(id);
  if (!list) return go('#/lists');
  const steps = `<div class="steps"><span class="step on"><b>1</b>${t('stepProducts')}</span><span class="step"><b>2</b>${t('stepCompare')}</span></div>`;
  const items = list.items
    .map(
      (i) => `<li class="card row"><a class="grow plain-link" href="#/product/${i.barcode}"><strong>${esc(i.name)}</strong><span class="muted small">${t('barcode', { code: i.barcode })}</span></a>
      <span class="qty"><button class="icon-btn boxed" data-action="qty" data-code="${i.barcode}" data-delta="1" aria-label="${t('increase')} ${esc(i.name)}">${icon('plus', 18)}</button><b aria-live="polite">${i.qty}</b><button class="icon-btn boxed" data-action="qty" data-code="${i.barcode}" data-delta="-1" aria-label="${t('decrease')} ${esc(i.name)}">${icon('minus', 18)}</button></span></li>`,
    )
    .join('');
  page(
    `${steps}
    <div class="row gap"><form class="search grow" data-form="list-search" role="search"><label class="field">${icon('plus', 22)}<input type="search" name="q" placeholder="${t('addProduct')}" aria-label="${t('addProduct')}" autocomplete="off"></label></form>
    <button class="icon-btn gold boxed" data-action="scan-to-list" aria-label="${t('scanToList')}">${icon('barcode', 22)}</button></div>
    <div id="results" class="stack"></div>
    ${items ? `<ul class="stack plain">${items}</ul>` : `<p class="muted">${t('listEmpty')}</p>`}
    <div class="actions push">
      ${list.items.length ? `<a class="btn" href="#/compare/${list.id}">${icon('scale', 20)}${t('compareBasket')}</a>` : ''}
      <button class="btn outline danger" data-action="delete-list">${icon('trash', 20)}${t('deleteList')}</button>
    </div>`,
    { title: list.name, back: '#/lists', tab: 'lists' },
  );
  scanTarget = { listId: list.id };
}

async function renderCompare(id: string): Promise<void> {
  const list = store.list(id);
  if (!list) return go('#/lists');
  page(`<p class="muted" aria-busy="true">${t('loading')}</p>`, { title: t('compareTitle'), back: `#/list/${id}`, tab: 'lists' });
  const products = new Map<string, Product>();
  try {
    await ensureMeta();
    const found = await Promise.all(list.items.map((i) => data.product(i.barcode)));
    found.forEach((p) => p && products.set(p.barcode, p));
  } catch {
    page(errorBox(), { title: t('compareTitle'), back: `#/list/${id}`, tab: 'lists' });
    return;
  }
  const stores = await data.stores();
  const near = stores && here ? nearestBranches(stores, here) : null;
  const totals = compareBasket(list.items, products, meta!.chains);
  const splitChains = near ? meta!.chains.filter((c) => (near.get(c.id)?.km ?? Infinity) <= MAX_KM) : meta!.chains;
  const units = list.items.reduce((s, i) => s + i.qty, 0);
  const foundText = (found: number) => (found === units ? t('allFound', { n: units }) : t('someFound', { found, n: units }));
  const [best, ...rest] = totals;
  const dearest = totals.filter((r) => r.found === best?.found).at(-1);
  const others = rest
    .map((r, i) => `<li class="card row"><span class="rank">${i + 2}</span><span class="grow"><strong>${esc(chainName(r.chain))}</strong><span class="muted small">${foundText(r.found)}</span></span><span class="end"><strong class="price">${shekel(r.total)}</strong>${r.found === best.found ? `<span class="small warn">+${shekel(r.total - best.total)}</span>` : ''}</span></li>`)
    .join('');
  page(
    `<p class="muted small summary">${icon('list', 18)}${esc(t('basketSummary', { list: list.name, n: units, c: totals.length }))}</p>
    ${best ? `<section class="best-basket" aria-label="${t('cheapestBasket')}">
      <span class="eyebrow">${t('cheapestBasket')}</span>
      <div class="line between"><h2>${esc(chainName(best.chain))}</h2><span class="big-price">${shekel(best.total)}</span></div>
      <span class="sub">${foundText(best.found)}</span>
      ${dearest && dearest !== best && dearest.total > best.total ? `<span class="save">${t('save', { amount: shekel(dearest.total - best.total) })}</span>` : ''}
    </section>` : ''}
    ${splitSection(splitBasket(list.items, products, splitChains, stopCost()), near, Boolean(stores))}
    ${others ? `<h2>${t('otherChains')}</h2><ul class="stack plain">${others}</ul>` : ''}
    <p class="muted small note">${icon('info', 16)}<span>${t('missingNote')} ${t('pricesFrom', { date: israeliDate(meta!.generated_at) })}</span></p>`,
    { title: t('compareTitle'), back: `#/list/${id}`, tab: 'lists' },
  );
}

function stopCost(): number {
  return store.settings.stopCost ?? 10;
}

const MAX_KM = 25;

function locateRow(near: Map<string, Nearest> | null, hasStores: boolean): string {
  if (!hasStores) return '';
  if (near) return `<p class="muted small note">${icon('pin', 16)}<span>${t('nearYou', { km: MAX_KM })}</span></p>`;
  return `<button class="btn outline" data-action="locate" ${locating ? 'disabled aria-busy="true"' : ''}>${icon('pin', 20)}${t(locating ? 'locating' : 'useLocation')}</button>`;
}

function branchText(chainId: string, near: Map<string, Nearest> | null): string {
  const b = near?.get(chainId);
  return b ? `<span class="muted small branch">${icon('pin', 14)}${esc(b.name || b.city)}, ${formatKm(b.km, lang())}</span>` : '';
}

function splitSection(r: SplitResult<{ barcode: string; qty: number; name: string }>, near: Map<string, Nearest> | null = null, hasStores = false): string {
  if (!r.split || !r.single) {
    return near ? `<section class="split" aria-label="${t('splitTitle')}"><h2>${t('splitTitle')}</h2><p class="muted">${t('splitNoNear', { km: MAX_KM })}</p></section>` : '';
  }
  const cost = `<label class="card row stop-cost">${icon('car', 22)}<span class="grow">${t('stopCost')}</span>₪<input type="number" inputmode="numeric" min="0" max="200" step="1" value="${stopCost()}" data-setting="stopCost" aria-label="${t('stopCost')}"></label>`;
  if (!r.worth) {
    return `<section class="split" aria-label="${t('splitTitle')}"><h2>${t('splitTitle')}</h2><p class="muted">${t('splitNotWorth', { saving: shekel(Math.max(0, r.saving)), cost: shekel(stopCost()) })}</p>${cost}${locateRow(near, hasStores)}</section>`;
  }
  const stops = r.split.stops
    .map((s, i) => `<li class="card row"><span class="rank gold">${i + 1}</span><span class="grow"><strong>${esc(chainName(s.chain))}</strong>${branchText(s.chain.id, near)}<span class="muted small">${s.items.map((it) => esc(it.name)).join(', ')}</span></span><strong class="price">${shekel(s.total)}</strong></li>`)
    .join('');
  const head = r.forced ? t('splitForced') : t('splitWorth', { net: shekel(r.net) });
  return `<section class="split" aria-label="${t('splitTitle')}"><h2>${t('splitTitle')}</h2>
    <div class="split-head"><span>${t('splitTwo')}</span><strong>${head}</strong></div>
    <ul class="stack plain">${stops}</ul>
    ${r.forced ? '' : `<p class="muted small">${t('splitMath', { single: shekel(r.single.total), split: shekel(r.split.total), cost: shekel(stopCost()) })}</p>`}
    ${cost}${locateRow(near, hasStores)}</section>`;
}

function renderDeals(): void {
  page(
    `<div class="empty"><span class="empty-art">${icon('tag', 60)}</span><h2>${t('dealsEmptyTitle')}</h2><p class="muted">${t('dealsEmptyText')}</p><button class="btn wide" data-action="scan">${icon('barcode', 20)}${t('scanButton')}</button></div>`,
    { title: t('dealsTitle'), tab: 'deals' },
  );
}

function renderAccount(): void {
  const theme = store.settings.theme;
  const chains = meta
    ? meta.chains.map((c) => `<li class="row between"><span>${esc(chainName(c))}</span><span class="muted small">${t('updatedOn', { date: israeliDate(c.updated, false) })}</span></li>`).join('')
    : '';
  const feedback = `https://github.com/adibend/barcode-price-compare/issues/new?title=${encodeURIComponent('משוב: ')}&body=${encodeURIComponent(`\n\n---\n${APP_VERSION} (${BUILD}) · ${isNative() ? 'Android' : 'Web'}`)}`;
  page(
    `${accountsEnabled() ? `<nav class="menu card" aria-label="${t('yourAccount')}">${accountRows()}</nav>` : ''}
    <nav class="menu card" aria-label="${t('account')}">
      <label class="menu-row">${icon('globe', 22)}<span class="grow">${t('language')}</span>
        <select data-setting="lang" aria-label="${t('language')}"><option value="he"${lang() === 'he' ? ' selected' : ''}>עברית</option><option value="en"${lang() === 'en' ? ' selected' : ''}>English</option></select></label>
      <label class="menu-row">${icon('moon', 22)}<span class="grow">${t('theme')}</span>
        <select data-setting="theme" aria-label="${t('theme')}">${(['system', 'light', 'dark'] as Theme[])
          .map((v) => `<option value="${v}"${theme === v ? ' selected' : ''}>${t(v === 'system' ? 'themeSystem' : v === 'light' ? 'themeLight' : 'themeDark')}</option>`)
          .join('')}</select></label>
      <button class="menu-row" data-action="tour">${icon('map', 22)}<span class="grow">${t('tour')}</span>${icon('chevron', 18)}</button>
      <a class="menu-row" href="${feedback}" target="_blank" rel="noopener">${icon('chat', 22)}<span class="grow">${t('feedback')}</span>${icon('chevron', 18)}</a>
    </nav>
    ${chains ? `<section class="card"><h2 class="small-title">${icon('store', 20)}${t('chainsStatus')}</h2><ul class="plain stack tight">${chains}</ul></section>` : ''}
    <p class="muted small center-text push">${t('version', { v: APP_VERSION, b: BUILD })}</p>`,
    { title: t('account'), back: '#/', tab: '' },
  );
}

// ---------- account, admin and AI assistant ----------

let me: Me | null = null;
let meLoading = false;
let authBusy = false;
let authError = '';

interface ChatItem {
  query: string;
  qty: number;
  product: Product | null;
}
interface ChatEntry {
  who: 'me' | 'ai';
  text: string;
  items?: ChatItem[];
}
const chat: ChatEntry[] = [];
let asking = false;

async function refreshMe(): Promise<void> {
  if (!currentUser()) {
    me = null;
    return;
  }
  meLoading = true;
  try {
    me = await fetchMe();
  } catch {
    me = null;
  } finally {
    meLoading = false;
  }
}

function accountRows(): string {
  if (!accountsEnabled()) return '';
  const user = currentUser();
  if (!user) return `<a class="menu-row" href="#/login">${icon('user', 22)}<span class="grow">${t('signInOrUp')}</span>${icon('chevron', 18)}</a>`;
  const status = me ? t(me.status === 'approved' ? 'statusApproved' : me.status === 'blocked' ? 'statusBlocked' : 'statusPending') : '';
  return `<div class="menu-row">${icon('user', 22)}<span class="grow"><strong>${esc(user.name || user.email)}</strong><span class="muted small block">${esc(user.email)}${status ? ` · ${status}` : ''}</span></span></div>
    ${me?.admin ? `<a class="menu-row" href="#/admin">${icon('shield', 22)}<span class="grow">${t('adminTitle')}</span>${icon('chevron', 18)}</a>` : ''}
    <button class="menu-row warn-text" data-action="sign-out">${icon('out', 22)}<span class="grow">${t('signOut')}</span></button>`;
}

function renderLogin(mode: string): void {
  if (!accountsEnabled()) return go('#/account');
  if (currentUser()) return go('#/assistant');
  const signup = mode === 'signup';
  page(
    `<div class="auth">
      <span class="auth-logo">${icon('cart', 44)}</span>
      <h1>${t(signup ? 'signUpTitle' : 'signInTitle')}</h1>
      <p class="muted center-text">${t('accountWhy')}</p>
      ${isNative() ? '' : `<button class="btn outline google" data-action="google" ${authBusy ? 'disabled' : ''}>${GOOGLE_ICON}${t('withGoogle')}</button><p class="or muted small">${t('or')}</p>`}
      <form class="stack" data-form="${signup ? 'signup' : 'signin'}">
        ${signup ? `<label class="field"><span>${t('yourName')}</span><input name="name" autocomplete="name" required maxlength="60"></label>` : ''}
        <label class="field"><span>${t('email')}</span><input name="email" type="email" autocomplete="email" required></label>
        <label class="field"><span>${t('password')}</span><input name="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" minlength="6" required></label>
        ${authError ? `<p class="error" role="alert">${t(authError as Key)}</p>` : ''}
        <button class="btn" type="submit" ${authBusy ? 'disabled aria-busy="true"' : ''}>${t(signup ? 'signUp' : 'signIn')}</button>
      </form>
      <a class="link center-text" href="#/login/${signup ? '' : 'signup'}">${t(signup ? 'haveAccount' : 'noAccount')}</a>
      ${signup ? '' : `<button class="link" data-action="reset-password">${t('forgotPassword')}</button>`}
      <p class="muted small center-text">${icon('shield', 16)} ${t('approvalNote')}</p>
    </div>`,
    { title: t(signup ? 'signUp' : 'signIn'), back: '#/account', tab: '' },
  );
}

const GOOGLE_ICON =
  '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3z"/><path fill="#34A853" d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22z"/><path fill="#FBBC05" d="M6.4 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.4H3.1a10 10 0 0 0 0 9.2z"/><path fill="#EA4335" d="M12 6c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.4L6.4 10C7.2 7.7 9.4 6 12 6z"/></svg>';

function gate(): string | null {
  if (!accountsEnabled()) return `<div class="empty"><span class="empty-art">${icon('spark', 60)}</span><h2>${t('aiSoonTitle')}</h2><p class="muted">${t('aiSoonText')}</p></div>`;
  if (!currentUser())
    return `<div class="empty"><span class="empty-art">${icon('spark', 60)}</span><h2>${t('assistantTitle')}</h2><p class="muted">${t('aiSignInText')}</p><a class="btn wide" href="#/login">${t('signInOrUp')}</a></div>`;
  if (!me) return meLoading ? `<p class="muted" aria-busy="true">${t('loading')}</p>` : errorBox();
  if (me.status === 'pending')
    return `<div class="empty"><span class="empty-art gold-bg">${icon('clock', 56)}</span><h1>${t('pendingTitle')}</h1><p class="muted">${t('pendingText')}</p><p class="muted small">${t('pendingMeanwhile')}</p><button class="btn wide" data-action="scan">${icon('barcode', 20)}${t('scanButton')}</button></div>`;
  if (me.status === 'blocked') return `<div class="empty"><h2>${t('blockedTitle')}</h2><p class="muted">${t('blockedText')}</p></div>`;
  if (!me.ai.enabled) return `<div class="empty"><span class="empty-art">${icon('spark', 60)}</span><h2>${t('aiSoonTitle')}</h2><p class="muted">${t('aiSoonText')}</p></div>`;
  return null;
}

function itemRow(item: ChatItem): string {
  if (!item.product) return `<li class="ai-item"><span>${esc(item.query)}${item.qty > 1 ? ` × ${item.qty}` : ''}</span><span class="muted small">${t('aiNotFound')}</span></li>`;
  const [best] = rankChains(item.product, meta?.chains ?? []);
  const price = best?.price ? `${shekel(best.price[0])} ${t('aiAt', { chain: chainName(best.chain) })}` : '';
  return `<li class="ai-item"><a href="#/product/${item.product.barcode}">${esc(item.product.name)}${item.qty > 1 ? ` × ${item.qty}` : ''}</a><strong class="sage-text">${price}</strong></li>`;
}

function basketLine(items: ChatItem[]): string {
  const found = items.filter((i) => i.product);
  if (!found.length || !meta) return '';
  const products = new Map(found.map((i) => [i.product!.barcode, i.product!]));
  const basket = found.map((i) => ({ barcode: i.product!.barcode, qty: i.qty, name: i.product!.name }));
  const [best] = compareBasket(basket, products, meta.chains);
  if (!best) return '';
  const split = splitBasket(basket, products, meta.chains, stopCost());
  const splitText = split.split && split.worth && !split.forced ? t('aiSplitWorth', { net: shekel(split.net) }) : split.split ? t('aiSplitNot', { cost: shekel(stopCost()) }) : '';
  return `<p>${t('aiBasket', { chain: esc(chainName(best.chain)), total: shekel(best.total) })} ${splitText}</p>`;
}

function bubble(entry: ChatEntry, index: number): string {
  if (entry.who === 'me') return `<div class="bubble me">${esc(entry.text)}</div>`;
  const items = entry.items ?? [];
  return `<div class="bubble ai"><span class="ai-head">${icon('spark', 18)}${esc(entry.text)}</span>
    ${items.length ? `<ul class="plain ai-items">${items.map(itemRow).join('')}</ul>${basketLine(items)}<p class="muted small">${t('aiPricesNote')}</p>
    <button class="btn small-btn" data-action="ai-save" data-index="${index}">${icon('list', 18)}${t('aiSaveList')}</button>` : ''}</div>`;
}

function renderAssistant(): void {
  const blocked = gate();
  if (blocked) return page(blocked, { title: t('assistantTitle'), back: '#/', tab: 'scan' });
  const left = Math.max(0, me!.ai.limit - me!.ai.used);
  const intro = chat.length ? '' : `<div class="bubble ai"><span class="ai-head">${icon('spark', 18)}${t('aiHello')}</span></div>`;
  const chips = [t('aiChip1'), t('aiChip2')].map((c) => `<button class="chip" data-action="ai-chip" data-text="${esc(c)}">${esc(c)}</button>`).join('');
  page(
    `<div class="chat">
      <p class="quota">${t('aiLeft', { n: left, limit: me!.ai.limit })}</p>
      ${intro}${chat.map(bubble).join('')}
      ${asking ? `<div class="bubble ai muted" aria-busy="true">${t('aiThinking')}</div>` : ''}
      ${chat.length ? '' : `<div class="chips">${chips}</div>`}
    </div>
    <form class="composer" data-form="ask"><input name="message" maxlength="500" autocomplete="off" placeholder="${t('aiPlaceholder')}" aria-label="${t('aiPlaceholder')}" ${asking || !left ? 'disabled' : ''}>
      <button class="icon-btn gold boxed" type="submit" aria-label="${t('send')}" ${asking || !left ? 'disabled' : ''}>${icon('send', 22)}</button></form>`,
    { title: t('assistantTitle'), back: '#/', tab: 'scan' },
  );
  document.querySelector<HTMLElement>('.chat')?.lastElementChild?.scrollIntoView({ block: 'end' });
}

async function ask(message: string): Promise<void> {
  if (!message.trim() || asking) return;
  chat.push({ who: 'me', text: message.trim() });
  asking = true;
  renderAssistant();
  try {
    const answer = await askAssistant(message.trim(), lang());
    await ensureMeta();
    const items = await Promise.all(
      answer.items.map(async (i) => {
        const [hit] = await data.search(i.query, 1).catch(() => []);
        const product = hit ? await data.product(hit[0]).catch(() => null) : null;
        return { query: i.query, qty: i.qty, product };
      }),
    );
    chat.push({ who: 'ai', text: answer.reply, items });
    if (me) me.ai.used = answer.used;
  } catch (error) {
    const code = error instanceof ApiError ? error.code : '';
    chat.push({ who: 'ai', text: t(code === 'quota' ? 'aiQuota' : 'aiError') });
    if (code === 'quota' && me) me.ai.used = me.ai.limit;
  } finally {
    asking = false;
    if (location.hash.startsWith('#/assistant')) renderAssistant();
  }
}

function saveChatList(index: number): void {
  const items = (chat[index]?.items ?? []).filter((i) => i.product);
  if (!items.length) return;
  const list = store.createList(t('aiListName', { date: israeliDate(new Date().toISOString(), false) }));
  for (const i of items) {
    store.addItem(list.id, i.product!.barcode, i.product!.name);
    if (i.qty > 1) store.changeQty(list.id, i.product!.barcode, i.qty - 1);
  }
  go(`#/list/${list.id}`);
}

let adminUsers: AdminUser[] | null = null;

async function renderAdmin(): Promise<void> {
  if (!me?.admin) return go('#/account');
  page(`<p class="muted" aria-busy="true">${t('loading')}</p>`, { title: t('adminTitle'), back: '#/account', tab: '' });
  try {
    adminUsers = (await fetchUsers()).users;
  } catch {
    return page(errorBox(), { title: t('adminTitle'), back: '#/account', tab: '' });
  }
  drawAdmin();
}

function drawAdmin(): void {
  const users = adminUsers ?? [];
  const pending = users.filter((u) => u.status === 'pending');
  const others = users.filter((u) => u.status !== 'pending');
  const aiToday = users.reduce((s, u) => s + u.aiToday, 0);
  const statusText = (s: string) => t(s === 'approved' ? 'statusApproved' : s === 'blocked' ? 'statusBlocked' : 'statusPending');
  const who = (u: AdminUser) => `<strong>${esc(u.name || u.email)}</strong><span class="muted small block">${esc(u.email)} · ${israeliDate(u.created, false)}</span>`;
  const pendingHtml = pending.length
    ? pending
        .map(
          (u) => `<li class="card stack tight"><div>${who(u)}</div><div class="row-buttons">
          <button class="btn sage-btn" data-action="user-status" data-uid="${esc(u.uid)}" data-status="approved">${icon('check', 18)}${t('approve')}</button>
          <button class="btn outline danger" data-action="user-status" data-uid="${esc(u.uid)}" data-status="blocked">${t('block')}</button></div></li>`,
        )
        .join('')
    : `<li class="muted">${t('noPending')}</li>`;
  const othersHtml = others
    .map(
      (u) => `<li class="menu-row"><span class="grow">${who(u)}<span class="muted small block">${t('aiTodayCount', { n: u.aiToday })}</span></span>
      <span class="small ${u.status === 'blocked' ? 'warn-text' : 'sage-text'}">${statusText(u.status)}</span>
      ${u.email === me?.email ? '' : `<button class="link" data-action="user-status" data-uid="${esc(u.uid)}" data-status="${u.status === 'blocked' ? 'approved' : 'blocked'}">${t(u.status === 'blocked' ? 'unblock' : 'block')}</button>`}</li>`,
    )
    .join('');
  page(
    `<div class="stats"><div class="card"><strong>${pending.length}</strong><span>${t('pendingCount')}</span></div><div class="card"><strong>${others.filter((u) => u.status === 'approved').length}</strong><span>${t('activeCount')}</span></div><div class="card"><strong>${aiToday}</strong><span>${t('aiTodayTotal')}</span></div></div>
    <h2>${t('waitingApproval')}</h2><ul class="plain stack">${pendingHtml}</ul>
    <h2>${t('usersTitle')}</h2><ul class="plain menu card">${othersHtml}</ul>
    <p class="muted small">${t('adminMailNote')}</p>`,
    { title: t('adminTitle'), back: '#/account', tab: '' },
  );
}

async function changeStatus(uid: string, status: Status): Promise<void> {
  try {
    await setUserStatus(uid, status);
    const user = adminUsers?.find((u) => u.uid === uid);
    if (user) user.status = status;
    toast(t(status === 'approved' ? 'approvedToast' : 'blockedToast'));
    drawAdmin();
  } catch {
    toast(t('aiError'));
  }
}

async function submitAuth(form: HTMLFormElement): Promise<void> {
  const f = new FormData(form);
  const email = String(f.get('email') ?? '').trim();
  const password = String(f.get('password') ?? '');
  authBusy = true;
  authError = '';
  try {
    if (form.dataset.form === 'signup') await signUp(email, password, String(f.get('name') ?? '').trim());
    else await signIn(email, password);
    await refreshMe();
    authBusy = false;
    go('#/assistant');
  } catch (error) {
    authBusy = false;
    authError = authErrorKey(error);
    render();
  }
}

// ---------- tour ----------

const TOUR: [Key, Key][] = [
  ['tour1Title', 'tour1'],
  ['tour2Title', 'tour2'],
  ['tour3Title', 'tour3'],
];

function tourHtml(): string {
  if (tourStep < 0) return '';
  const [title, text] = TOUR[tourStep];
  const last = tourStep === TOUR.length - 1;
  return `<div class="overlay" role="dialog" aria-modal="true" aria-labelledby="tour-title"><div class="sheet">
    <span class="dots">${TOUR.map((_, i) => `<i class="${i === tourStep ? 'on' : ''}"></i>`).join('')}</span>
    <h2 id="tour-title">${t(title)}</h2><p>${t(text)}</p>
    <div class="actions"><button class="btn" data-action="tour-next">${t(last ? 'done' : 'next')}</button>${last ? '' : `<button class="btn outline" data-action="tour-end">${t('skip')}</button>`}</div>
  </div></div>`;
}

// ---------- actions ----------

async function ensureMeta(): Promise<Meta> {
  meta ??= await data.loadMeta();
  return meta;
}

async function startScan(): Promise<void> {
  if (isNative()) {
    try {
      const code = await scanNative();
      if (code) handleCode(code);
    } catch {
      toast(t('cameraBlocked'));
      go('#/scan');
    }
    return;
  }
  go('#/scan');
}

async function handleCode(raw: string): Promise<void> {
  const code = normalizeBarcode(raw) ?? raw.replace(/\D/g, '');
  if (!code) return;
  if (scanTarget) {
    const listId = scanTarget.listId;
    let name = code;
    try {
      name = (await data.product(code))?.name || code;
    } catch {
      // Offline: keep the barcode as the name for now.
    }
    const list = store.addItem(listId, code, name);
    if (list) toast(t('addedToList', { list: list.name }));
    go(`#/list/${listId}`);
    return;
  }
  go(`#/product/${code}`);
}

function addToList(code: string, name: string): void {
  let list: ShoppingList | undefined = store.lists[0];
  if (!list) list = store.createList(t('defaultListName'));
  store.addItem(list.id, code, name);
  toast(t('addedToList', { list: list.name }));
}

let searchSeq = 0;
async function showResults(query: string, intoList: boolean): Promise<void> {
  const box = document.getElementById('results');
  if (!box) return;
  const seq = ++searchSeq;
  const asCode = normalizeBarcode(query);
  if (asCode && /^\d+$/.test(query.trim())) {
    box.innerHTML = `<button class="card row result" data-action="pick" data-code="${asCode}" data-name="${asCode}">${icon('barcode', 20)}<span class="grow">${t('barcode', { code: asCode })}</span></button>`;
    return;
  }
  if (query.trim().length < 2) {
    box.innerHTML = '';
    return;
  }
  box.setAttribute('aria-busy', 'true');
  try {
    const hits = await data.search(query, 12);
    if (seq !== searchSeq) return;
    box.innerHTML = hits
      .map(([code, name]) => `<button class="card row result" data-action="pick" data-code="${code}" data-name="${esc(name)}">${icon(intoList ? 'plus' : 'search', 20)}<span class="grow">${esc(name)}</span></button>`)
      .join('');
  } catch {
    box.innerHTML = `<p class="muted">${t('offline')}</p>`;
  } finally {
    box.removeAttribute('aria-busy');
  }
}

root.addEventListener('click', (event) => {
  const el = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
  if (!el) return;
  const action = el.dataset.action;
  switch (action) {
    case 'scan':
      scanTarget = null;
      void startScan();
      break;
    case 'scan-to-list':
      void startScan();
      break;
    case 'retry':
      render();
      break;
    case 'add-to-list':
      addToList(el.dataset.code!, el.dataset.name!);
      break;
    case 'pick':
      if (location.hash.startsWith('#/list/') && scanTarget) {
        const list = store.addItem(scanTarget.listId, el.dataset.code!, el.dataset.name!);
        if (list) toast(t('addedToList', { list: list.name }));
        render();
      } else {
        go(`#/product/${el.dataset.code}`);
      }
      break;
    case 'qty':
      if (scanTarget) store.changeQty(scanTarget.listId, el.dataset.code!, Number(el.dataset.delta));
      render();
      break;
    case 'new-list': {
      const list = store.createList(store.lists.length ? `${t('newList')} ${store.lists.length + 1}` : t('defaultListName'));
      go(`#/list/${list.id}`);
      break;
    }
    case 'delete-list':
      if (scanTarget) store.deleteList(scanTarget.listId);
      scanTarget = null;
      go('#/lists');
      break;
    case 'tour':
      tourStep = 0;
      render();
      break;
    case 'tour-next':
      tourStep = tourStep + 1 < TOUR.length ? tourStep + 1 : -1;
      if (tourStep < 0) store.updateSettings({ tourDone: true });
      render();
      break;
    case 'tour-end':
      tourStep = -1;
      store.updateSettings({ tourDone: true });
      render();
      break;
    case 'google':
      authBusy = true;
      authError = '';
      signInWithGoogle()
        .then(refreshMe)
        .then(() => go('#/assistant'))
        .catch((error: unknown) => {
          authError = authErrorKey(error);
        })
        .finally(() => {
          authBusy = false;
          if (location.hash.startsWith('#/login')) render();
        });
      break;
    case 'reset-password': {
      const email = document.querySelector<HTMLInputElement>('input[name=email]')?.value.trim() ?? '';
      if (!email) {
        toast(t('enterEmailFirst'));
        break;
      }
      resetPassword(email)
        .then(() => toast(t('resetSent')))
        .catch(() => toast(t('errGeneric')));
      break;
    }
    case 'sign-out':
      void signOut().then(() => {
        me = null;
        chat.length = 0;
        render();
      });
      break;
    case 'ai-chip':
      void ask(el.dataset.text ?? '');
      break;
    case 'ai-save':
      saveChatList(Number(el.dataset.index));
      break;
    case 'user-status':
      void changeStatus(el.dataset.uid ?? '', el.dataset.status as Status);
      break;
    case 'locate':
      locating = true;
      render();
      currentPosition()
        .then((p) => {
          here = p;
        })
        .catch(() => toast(t('locationDenied')))
        .finally(() => {
          locating = false;
          render();
        });
      break;
    case 'update':
      if (isNative()) window.open(APK_URL, '_system');
      else location.reload();
      break;
  }
});

root.addEventListener('submit', (event) => {
  const form = event.target as HTMLFormElement;
  event.preventDefault();
  if (form.dataset.form === 'signin' || form.dataset.form === 'signup') return void submitAuth(form);
  if (form.dataset.form === 'ask') {
    const input = form.elements.namedItem('message') as HTMLInputElement;
    const text = input.value;
    input.value = '';
    return void ask(text);
  }
  const value = String(new FormData(form).get(form.dataset.form === 'manual' ? 'code' : 'q') ?? '');
  if (form.dataset.form === 'manual') void handleCode(value);
  else void showResults(value, form.dataset.form === 'list-search');
});

root.addEventListener('input', (event) => {
  const input = event.target as HTMLInputElement;
  const form = input.form;
  if (form?.dataset.form === 'search' || form?.dataset.form === 'list-search') void showResults(input.value, form.dataset.form === 'list-search');
});

root.addEventListener('change', (event) => {
  const select = event.target as HTMLSelectElement;
  if (select.dataset.setting === 'lang') {
    store.updateSettings({ lang: select.value as Lang });
    setLang(select.value as Lang);
    document.title = t('appName');
    render();
  } else if (select.dataset.setting === 'stopCost') {
    const value = Math.max(0, Math.min(200, Number(select.value) || 0));
    store.updateSettings({ stopCost: value });
    render();
  } else if (select.dataset.setting === 'theme') {
    store.updateSettings({ theme: select.value as Theme });
    applyTheme(select.value as Theme);
  }
});

// ---------- routing ----------

function render(): void {
  stopCamera?.();
  stopCamera = null;
  const [, route = '', arg = ''] = location.hash.split('/');
  if (route !== 'list' && route !== 'scan') scanTarget = null;
  switch (route) {
    case 'scan':
      void renderScan();
      break;
    case 'product':
      void renderProduct(decodeURIComponent(arg));
      break;
    case 'lists':
      renderLists();
      break;
    case 'list':
      renderList(arg);
      break;
    case 'compare':
      void renderCompare(arg);
      break;
    case 'deals':
      renderDeals();
      break;
    case 'account':
      renderAccount();
      break;
    case 'login':
      renderLogin(arg);
      break;
    case 'assistant':
      renderAssistant();
      break;
    case 'admin':
      void renderAdmin();
      break;
    default:
      renderHome();
  }
  window.scrollTo(0, 0);
}

async function refreshUpdate(): Promise<void> {
  const found = await checkForUpdate();
  if (found?.version !== update?.version) {
    update = found;
    if (!location.hash.startsWith('#/scan')) render();
  }
}

function openDeepLink(url: string): void {
  // salchacham://product/7290000066318 opens that product.
  const match = /product\/(\d+)/.exec(url);
  if (match) {
    tourStep = -1;
    go(`#/product/${match[1]}`);
  }
}

async function start(): Promise<void> {
  setLang(detectLang());
  document.title = t('appName');
  applyTheme(store.settings.theme);
  if (!store.settings.tourDone && !location.hash.startsWith('#/product')) tourStep = 0;
  window.addEventListener('hashchange', render);
  render();
  ensureMeta().then(() => location.hash.startsWith('#/product') || location.hash.startsWith('#/scan') || render(), () => undefined);
  void refreshUpdate();
  if (accountsEnabled()) {
    const accountRoute = () => /^#\/(account|assistant|admin|login)/.test(location.hash);
    onUserChange(() => void refreshMe().then(() => accountRoute() && render()));
    void startAuth()
      .then(refreshMe)
      .then(() => accountRoute() && render());
  }
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void refreshUpdate());
  if (isNative()) {
    void CapApp.addListener('resume', () => void refreshUpdate());
    void CapApp.addListener('appUrlOpen', ({ url }) => openDeepLink(url));
    void CapApp.addListener('backButton', ({ canGoBack }) => (canGoBack ? history.back() : void CapApp.exitApp()));
    const launch = await CapApp.getLaunchUrl();
    if (launch?.url) openDeepLink(launch.url);
  }
}

void start();

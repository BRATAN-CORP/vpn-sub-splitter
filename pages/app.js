// Per-user landing page logic.
//
// Flow:
//   1. User pastes their token (or it's recalled from localStorage).
//   2. We call Worker `_meta` endpoint to learn which groups are available
//      *for this token*. The Worker enforces auth — we never trust client.
//   3. For each group, render: label, count, copy-URL button, QR code.
//
// The Worker base URL is injected at deploy time. The string literal below
// is a sentinel that the GitHub Pages build workflow rewrites to the real URL.
// If we see the sentinel at runtime, it means the page was served outside
// the deploy pipeline (e.g. `python -m http.server pages/` for local preview);
// in that case we fall back to a `?w=` query param so devs can still test.
const WORKER_BASE_DEFAULT = '__WORKER_BASE_URL__';

// Compare against this sentinel rather than the literal — it's built from
// string concatenation at runtime so the build-time substitution can't
// rewrite it too. Without this, every comparison below would be
// `'<real url>' !== '<real url>'` after deploy and we'd never find the URL.
const UNREPLACED_SENTINEL = `__WORKER_BASE${'_URL__'}`;

function workerBase() {
  const fromMeta = document.querySelector('meta[name="worker-base"]');
  if (fromMeta?.content && fromMeta.content !== UNREPLACED_SENTINEL) {
    return fromMeta.content.replace(/\/+$/, '');
  }
  if (WORKER_BASE_DEFAULT && WORKER_BASE_DEFAULT !== UNREPLACED_SENTINEL) {
    return WORKER_BASE_DEFAULT.replace(/\/+$/, '');
  }
  const u = new URL(window.location.href);
  const fromQuery = u.searchParams.get('w');
  if (fromQuery) return fromQuery.replace(/\/+$/, '');
  return null;
}

const STORAGE_KEY = 'vpn-sub-splitter:token';
const TOKEN_RE = /^[0-9a-f]{64}$/;

const $token = document.getElementById('token');
const $load = document.getElementById('load');
const $forget = document.getElementById('forget');
const $status = document.getElementById('status');
const $groups = document.getElementById('groups');
const $list = document.getElementById('group-list');
const $meta = document.getElementById('meta');

function setStatus(kind, text) {
  $status.hidden = false;
  $status.className = `status ${kind}`;
  $status.textContent = text;
}
function clearStatus() {
  $status.hidden = true;
  $status.textContent = '';
}

const saved = localStorage.getItem(STORAGE_KEY);
if (saved) {
  $token.value = saved;
}

$load.addEventListener('click', () => loadFor($token.value.trim()));
$token.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter') loadFor($token.value.trim());
});
$forget.addEventListener('click', () => {
  localStorage.removeItem(STORAGE_KEY);
  $token.value = '';
  $list.innerHTML = '';
  $groups.hidden = true;
  setStatus('ok', 'Токен забыт.');
});

async function loadFor(token) {
  clearStatus();
  $list.innerHTML = '';
  $groups.hidden = true;

  if (!TOKEN_RE.test(token)) {
    setStatus('error', 'Токен должен быть ровно 64 символа в нижнем регистре hex (0–9, a–f).');
    return;
  }
  const base = workerBase();
  if (!base) {
    setStatus(
      'error',
      'Worker URL не настроен. Если ты разработчик и открыл страницу локально — добавь ?w=https://your-worker.workers.dev в URL.',
    );
    return;
  }

  let meta;
  try {
    const res = await fetch(`${base}/s/${token}/_meta`, {
      method: 'GET',
      credentials: 'omit',
      mode: 'cors',
    });
    if (res.status === 404) {
      setStatus('error', 'Токен не распознан или нет доступа.');
      return;
    }
    if (res.status === 429) {
      setStatus('error', 'Слишком много запросов. Подожди минуту и попробуй снова.');
      return;
    }
    if (!res.ok) {
      setStatus('error', `Worker вернул HTTP ${res.status}.`);
      return;
    }
    meta = await res.json();
  } catch (err) {
    // 'Failed to fetch' typically means: CORS rejected (Worker didn't set
    // access-control-allow-origin), DNS / TLS failure, or workers.dev is
    // blocked on this network. Give the user a hint instead of just the
    // raw browser message.
    const msg = err?.message ?? String(err);
    const hint =
      /failed to fetch|networkerror/i.test(msg) || err?.name === 'TypeError'
        ? ' Проверь, что Worker задеплоен и доступен из твоей сети (workers.dev иногда режут провайдеры).'
        : '';
    setStatus('error', `Не удалось связаться с Worker: ${msg}.${hint}`);
    return;
  }

  // Persist only after a successful fetch so we don't store junk tokens.
  localStorage.setItem(STORAGE_KEY, token);

  $meta.textContent = `Метка: ${meta.label} · всего узлов в подписке: ${meta.total_proxies}${
    meta.upstream_stale ? ' · отдаём из stale-кэша (апстрим временно недоступен)' : ''
  }`;
  for (const g of meta.groups) {
    $list.appendChild(renderGroup(base, token, g));
  }
  $groups.hidden = false;
  setStatus('ok', 'Готово. Скопируй нужную ссылку в свой VPN-клиент.');
}

function renderGroup(base, token, g) {
  const li = document.createElement('li');
  li.className = 'group';

  const id = document.createElement('div');
  id.className = 'group-id';
  id.textContent = g.id;
  li.appendChild(id);

  const count = document.createElement('div');
  count.className = 'group-count';
  count.textContent = `${g.count} узл${pluralRu(g.count)}`;
  li.appendChild(count);

  const label = document.createElement('div');
  label.className = 'group-label';
  label.textContent = g.label;
  label.style.gridColumn = '1 / -1';
  li.appendChild(label);

  if (g.description) {
    const desc = document.createElement('p');
    desc.className = 'group-desc';
    desc.textContent = g.description;
    li.appendChild(desc);
  }

  const url = `${base}/s/${token}/${g.id}`;
  const urlBox = document.createElement('div');
  urlBox.className = 'group-url';
  urlBox.textContent = url;
  li.appendChild(urlBox);

  const actions = document.createElement('div');
  actions.className = 'group-actions';

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.textContent = 'Скопировать ссылку';
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(url);
      copyBtn.textContent = 'Скопировано ✓';
      setTimeout(() => {
        copyBtn.textContent = 'Скопировать ссылку';
      }, 1200);
    } catch {
      copyBtn.textContent = 'Не получилось';
    }
  });
  actions.appendChild(copyBtn);

  const qrBtn = document.createElement('button');
  qrBtn.type = 'button';
  qrBtn.className = 'ghost';
  qrBtn.textContent = 'Показать QR';
  qrBtn.addEventListener('click', async () => {
    const existing = li.querySelector('canvas.qr, .qr-error');
    if (existing) {
      existing.remove();
      qrBtn.textContent = 'Показать QR';
      return;
    }
    qrBtn.disabled = true;
    qrBtn.textContent = 'Рисую…';
    try {
      await drawQr(li, url);
      qrBtn.textContent = 'Скрыть QR';
    } catch (err) {
      const msg = document.createElement('p');
      msg.className = 'qr-error group-desc';
      msg.style.color = 'var(--error)';
      msg.textContent = `Не удалось нарисовать QR: ${err?.message ?? err}`;
      li.appendChild(msg);
      qrBtn.textContent = 'Показать QR';
    } finally {
      qrBtn.disabled = false;
    }
  });
  actions.appendChild(qrBtn);

  li.appendChild(actions);
  return li;
}

function pluralRu(n) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return '';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'а';
  return 'ов';
}

// QR code drawing — uses a vendored pure-JS QR library loaded on demand. The
// library lives in `qrcode.mjs` next to this file so the page is fully
// self-contained and works on networks where third-party CDNs (esm.sh,
// jsdelivr, unpkg) are blocked or flaky.
async function drawQr(parent, text) {
  const QRCode = await loadQrLib();
  const canvas = document.createElement('canvas');
  canvas.className = 'qr';
  canvas.style.gridColumn = '1 / -1';
  await QRCode.toCanvas(canvas, text, { width: 240, margin: 2, errorCorrectionLevel: 'M' });
  parent.appendChild(canvas);
}

let qrLibPromise = null;
function loadQrLib() {
  if (!qrLibPromise) {
    qrLibPromise = import('./qrcode.mjs').then((m) => m.default || m);
  }
  return qrLibPromise;
}

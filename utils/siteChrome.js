/**
 * Общий «хром» сайта, который вставляется в конец каждой HTML-страницы:
 *  - слой пользовательского фона (личный фон или общий);
 *  - плавающая кнопка и модалка настройки фона.
 *
 * Так не нужно править 24 EJS-шаблона: app.js один раз внедряет этот блок
 * перед </body>.
 */

function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (char) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
    }[char]));
}

function escapeCssUrl(value) {
    return String(value == null ? '' : value)
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "\\'")
        .replace(/[\r\n]+/g, '')
        .replace(/</g, '%3C')
        .replace(/>/g, '%3E');
}

function clampOverlay(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return 0.55;
    return Math.min(0.92, Math.max(0, number));
}

function backgroundStyle(background) {
    if (!background || typeof background !== 'object') return '';

    const hasFile = Boolean(background.fileKey || background.filePath);
    const url = hasFile
        ? `/site/background?v=${Number(background.version) || 0}`
        : String(background.url || '').trim();

    if (!url) return '';

    const overlay = clampOverlay(background.overlay);
    const overlayTop = Math.min(0.95, overlay);
    const overlayBottom = Math.min(0.97, overlay + 0.12);
    const safeUrl = escapeCssUrl(url);

    return `
<style id="hikigaya-site-bg">
body {
    --hk-overlay-top: ${overlayTop.toFixed(2)};
    --hk-overlay-bottom: ${overlayBottom.toFixed(2)};
    background-image:
        linear-gradient(180deg, rgba(5, 5, 7, var(--hk-overlay-top)), rgba(5, 5, 7, var(--hk-overlay-bottom))),
        url('${safeUrl}'),
        radial-gradient(ellipse 80% 55% at 50% -10%, rgba(255, 255, 255, 0.08), transparent 60%),
        radial-gradient(ellipse 60% 45% at 100% 100%, rgba(255, 255, 255, 0.04), transparent 65%),
        linear-gradient(180deg, #060608 0%, #050507 45%, #08080b 100%);
    background-size: auto, cover, auto, auto, auto;
    background-position: center, center, center, center, center;
    background-repeat: no-repeat;
    background-attachment: fixed;
}
</style>`;
}

function clampChannel(value) {
    return Math.min(255, Math.max(0, value));
}

/** Личный акцент пользователя живёт в CSS-переменных и работает на всех страницах. */
function accentStyle(profile) {
    const accent = profile && typeof profile.accent === 'string' ? profile.accent.trim() : '';
    if (!/^#[0-9a-f]{6}$/i.test(accent)) return '';

    const r = clampChannel(parseInt(accent.slice(1, 3), 16));
    const g = clampChannel(parseInt(accent.slice(3, 5), 16));
    const b = clampChannel(parseInt(accent.slice(5, 7), 16));

    return `
<style id="hikigaya-site-accent">
:root {
    --hk-accent: ${accent.toLowerCase()};
    --hk-accent-soft: rgba(${r}, ${g}, ${b}, 0.16);
    --hk-accent-line: rgba(${r}, ${g}, ${b}, 0.42);
    --hk-accent-glow: rgba(${r}, ${g}, ${b}, 0.24);
}
</style>`;
}

function winterChrome() {
    return `
<div id="hk-snow" class="hk-snow" aria-hidden="true"></div>
<button id="hk-snow-toggle" class="hk-fab hk-fab-snow" type="button" title="Снег вкл/выкл" aria-label="Снег вкл/выкл">❄</button>
<script>
(function () {
    var root = document.getElementById('hk-snow');
    var toggle = document.getElementById('hk-snow-toggle');
    if (!root || !toggle) return;

    var key = 'hikigaya-snow';
    var enabled = localStorage.getItem(key);
    if (enabled === null) enabled = '1';

    function setState(on) {
        root.classList.toggle('is-off', !on);
        toggle.classList.toggle('is-off', !on);
        toggle.setAttribute('aria-pressed', on ? 'true' : 'false');
        localStorage.setItem(key, on ? '1' : '0');
    }

    toggle.addEventListener('click', function () { setState(root.classList.contains('is-off')); });
    setState(enabled === '1');

    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    var count = Math.min(42, Math.max(18, Math.floor(window.innerWidth / 28)));
    for (var i = 0; i < count; i++) {
        var flake = document.createElement('span');
        var size = 2 + Math.random() * 3.5;
        var left = Math.random() * 100;
        var duration = 10 + Math.random() * 14;
        var delay = -Math.random() * duration;
        var drift = (Math.random() * 40 - 20).toFixed(1);
        flake.className = 'hk-snowflake';
        flake.style.left = left + 'vw';
        flake.style.width = size.toFixed(2) + 'px';
        flake.style.height = size.toFixed(2) + 'px';
        flake.style.opacity = (0.25 + Math.random() * 0.55).toFixed(2);
        flake.style.animationDuration = duration.toFixed(2) + 's';
        flake.style.animationDelay = delay.toFixed(2) + 's';
        flake.style.setProperty('--drift', drift + 'px');
        root.appendChild(flake);
    }
})();
</script>`;
}

function settingsChrome({ isAdmin, background, personal }) {
    const overlayPercent = Math.round(clampOverlay(background && background.overlay) * 100);
    const currentUrl = escapeHtml(personal && personal.url ? personal.url : '');
    const hasPersonal = Boolean(personal);
    const sourceLabel = hasPersonal
        ? (personal.fileKey || personal.filePath ? 'стоит твоя картинка' : personal.url ? 'стоит твоя ссылка' : 'твой фон')
        : (background && (background.fileKey || background.filePath || background.url) ? 'сейчас общий фон сайта' : 'фон не задан');

    const scopeField = isAdmin ? `
            <div class="hk-field">
                <span>Куда применить</span>
                <div class="hk-scope">
                    <label><input type="radio" name="scope" value="user" checked> Только мне</label>
                    <label><input type="radio" name="scope" value="global"> Всем (фон сайта)</label>
                </div>
            </div>` : '';

    return `
<button id="hk-bg-fab" class="hk-fab" type="button" title="Настроить фон сайта" aria-label="Настроить фон сайта">🎨</button>
<div id="hk-bg-modal" class="hk-modal" hidden>
    <div class="hk-modal-card" role="dialog" aria-modal="true" aria-label="Фон сайта">
        <div class="hk-modal-head">
            <div>
                <h3>Фон сайта</h3>
                <p class="hk-modal-sub">${escapeHtml(sourceLabel)}</p>
            </div>
            <button id="hk-bg-close" class="hk-icon-btn" type="button" aria-label="Закрыть">✕</button>
        </div>
        <form id="hk-bg-form" enctype="multipart/form-data">
            ${scopeField}
            <label class="hk-field">
                <span>Своя картинка (JPG, PNG, WEBP, GIF)</span>
                <input type="file" name="background" accept="image/*">
            </label>
            <label class="hk-field">
                <span>или ссылка на картинку</span>
                <input type="url" name="url" placeholder="https://..." value="${currentUrl}">
            </label>
            <label class="hk-field">
                <span>Затемнение: <b id="hk-bg-ov-val">${overlayPercent}%</b></span>
                <input id="hk-bg-ov" type="range" name="overlay" min="0" max="92" step="1" value="${overlayPercent}">
            </label>
            <div class="hk-modal-actions">
                <button type="submit" class="btn-primary">Применить</button>
                <button type="button" id="hk-bg-remove" class="btn-ghost">Сбросить</button>
            </div>
            <p id="hk-bg-status" class="hk-status" aria-live="polite"></p>
        </form>
    </div>
</div>
<script>
(function () {
    var fab = document.getElementById('hk-bg-fab');
    var modal = document.getElementById('hk-bg-modal');
    if (!fab || !modal) return;

    var status = document.getElementById('hk-bg-status');
    var form = document.getElementById('hk-bg-form');
    var range = document.getElementById('hk-bg-ov');
    var rangeValue = document.getElementById('hk-bg-ov-val');

    function open() { modal.hidden = false; }
    function close() { modal.hidden = true; }

    fab.addEventListener('click', open);
    document.getElementById('hk-bg-close').addEventListener('click', close);
    modal.addEventListener('click', function (event) {
        if (event.target === modal) close();
    });
    document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape' && !modal.hidden) close();
    });

    function selectedScope() {
        var checked = form.querySelector('input[name="scope"]:checked');
        return checked ? checked.value : 'user';
    }

    function endpoint(scope, action) {
        if (scope === 'global') {
            return action === 'remove' ? '/admin/site/background/remove' : '/admin/site/background';
        }
        return action === 'remove' ? '/api/site/background/remove' : '/api/site/background';
    }

    function readJson(response) {
        return response.json().then(function (data) {
            return { response: response, data: data };
        });
    }

    if (range && rangeValue) {
        range.addEventListener('input', function () {
            rangeValue.textContent = range.value + '%';
            var root = document.body;
            var overlay = Math.min(0.92, Math.max(0, Number(range.value) / 100));
            root.style.setProperty('--hk-overlay-top', overlay.toFixed(2));
            root.style.setProperty('--hk-overlay-bottom', Math.min(0.97, overlay + 0.12).toFixed(2));
        });
    }

    form.addEventListener('submit', function (event) {
        event.preventDefault();
        var scope = selectedScope();
        status.textContent = scope === 'global' ? 'Сохраняю фон для всех...' : 'Сохраняю твой фон...';
        fetch(endpoint(scope, 'set'), { method: 'POST', body: new FormData(form) })
            .then(readJson)
            .then(function (result) {
                if (!result.response.ok || !result.data.success) throw new Error(result.data.error || 'Ошибка сохранения');
                status.textContent = 'Готово, обновляю...';
                window.location.reload();
            })
            .catch(function (error) { status.textContent = '❌ ' + error.message; });
    });

    document.getElementById('hk-bg-remove').addEventListener('click', function () {
        var scope = selectedScope();
        status.textContent = scope === 'global' ? 'Сбрасываю фон сайта...' : 'Сбрасываю твой фон...';
        fetch(endpoint(scope, 'remove'), { method: 'POST' })
            .then(readJson)
            .then(function (result) {
                if (!result.response.ok || !result.data.success) throw new Error(result.data.error || 'Ошибка');
                window.location.reload();
            })
            .catch(function (error) { status.textContent = '❌ ' + error.message; });
    });
})();
</script>`;
}

function buildSiteChrome({ isAdmin, user, background, personal, profile }) {
    let html = backgroundStyle(background);
    html += accentStyle(profile);
    html += winterChrome();
    if (user) html += settingsChrome({ isAdmin, background, personal });
    return html;
}

module.exports = { buildSiteChrome };

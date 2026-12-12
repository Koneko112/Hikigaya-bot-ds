// HIKIGAYA // VERIFY — клиентская логика страницы верификации

function setStatus(kind, text) {
    const status = document.getElementById('status');
    if (!status) return;
    status.className = kind;
    status.textContent = text;
}

function initVerify() {
    const checkbox = document.getElementById('agree');
    const btn = document.getElementById('verifyBtn');
    if (!checkbox || !btn) return;

    checkbox.addEventListener('change', () => {
        btn.disabled = !checkbox.checked;
    });

    btn.addEventListener('click', async () => {
        btn.disabled = true;
        btn.textContent = 'Отправка...';
        setStatus('loading', 'Подтверждение...');

        try {
            const res = await fetch('/api/verify-agree', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
            });
            const data = await res.json().catch(() => ({}));

            if (res.ok && data.success) {
                setStatus('success', '✅ ' + (data.message || 'Готово'));
                btn.textContent = 'Готово';
                setTimeout(() => {
                    window.location.href = '/dashboard';
                }, 1600);
            } else {
                setStatus('error', '❌ ' + (data.error || 'Не удалось подтвердить'));
                btn.disabled = false;
                btn.textContent = 'Подтвердить';
            }
        } catch {
            setStatus('error', '❌ Ошибка соединения');
            btn.disabled = false;
            btn.textContent = 'Подтвердить';
        }
    });
}

async function checkAuth() {
    try {
        const res = await fetch('/api/me', { credentials: 'same-origin' });
        if (!res.ok) return;
        const data = await res.json();
        if (!data.user) return;

        const footer = document.querySelector('.footer');
        if (!footer) return;

        footer.innerHTML = `
            <p>Вы вошли как <span class="user-name">${escapeHtml(data.user.username || 'пользователь')}</span></p>
            <a href="/dashboard" class="discord-btn">Перейти в панель →</a>
        `;
    } catch {
        // Пользователь не авторизован — показываем кнопку входа.
    }
}

function escapeHtml(value) {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

initVerify();
checkAuth();

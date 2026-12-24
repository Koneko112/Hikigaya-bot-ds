/**
 * Экономика: админские начисления/списания и аудит.
 *
 * Вынесено из dashboard/routes.js. Зависимости передаются явно.
 */
module.exports = function registerEconomyRoutes({ router, isSuperAdmin, economyManager, pushEconomyAudit, economyAuditStore, settings }) {
    function eco(req){ return economyManager.forGuild(req.guildId || settings.defaultGuildId || settings.guildId); }
    function activeGuild(req){ return String(req.guildId || settings.defaultGuildId || settings.guildId); }
    function auditEntries(req, limit) {
        const data = economyAuditStore.load();
        const gid = activeGuild(req);
        const all = Array.isArray(data.entries) ? data.entries : [];
        return all
            .filter((e) => String(e.guildId || settings.defaultGuildId || settings.guildId) === gid)
            .slice(0, limit);
    }
    router.post('/api/admin/economy/add', isSuperAdmin, (req, res) => {
        const amount = Number.parseInt(req.body.amount, 10);
        const userId = String(req.body.userId || '').trim();
        const reason = String(req.body.reason || '').trim().slice(0, 200);
        if (!/^\d{5,25}$/.test(userId) || !Number.isFinite(amount) || amount <= 0) {
            return res.status(400).json({ success: false, error: 'Укажите корректный ID и сумму (больше 0)' });
        }
        if (amount > 1000000000) {
            return res.status(400).json({ success: false, error: 'Слишком большая сумма' });
        }
        const before = eco(req).getUserBalance(userId);
        const balance = eco(req).addBalance(userId, amount);
        const entry = { guildId: activeGuild(req), action: 'add', by: req.user?.id, byName: req.user?.username, to: userId, amount, before, after: balance, reason: reason || null };
        console.log('[economy] add', { guildId: req.guildId, ...entry });
        pushEconomyAudit(entry);
        res.json({ success: true, balance, before, userId, amount });
    });
    
    router.post('/api/admin/economy/remove', isSuperAdmin, (req, res) => {
        const amount = Number.parseInt(req.body.amount, 10);
        const userId = String(req.body.userId || '').trim();
        const reason = String(req.body.reason || '').trim().slice(0, 200);
        if (!/^\d{5,25}$/.test(userId) || !Number.isFinite(amount) || amount <= 0) {
            return res.status(400).json({ success: false, error: 'Укажите корректный ID и сумму (больше 0)' });
        }
        if (amount > 1000000000) {
            return res.status(400).json({ success: false, error: 'Слишком большая сумма' });
        }
        const before = eco(req).getUserBalance(userId);
        const balance = eco(req).addBalance(userId, -amount);
        const entry = { guildId: activeGuild(req), action: 'remove', by: req.user?.id, byName: req.user?.username, to: userId, amount, before, after: balance, reason: reason || null };
        console.log('[economy] remove', { guildId: req.guildId, ...entry });
        pushEconomyAudit(entry);
        res.json({ success: true, balance, before, userId, amount });
    });
    
    router.get('/api/admin/economy/audit', isSuperAdmin, (req, res) => {
        const limit = Math.min(200, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
        const entries = auditEntries(req, limit);
        res.json({ success: true, entries });
    });

    // Страница аудита экономики (кто/кому/сколько/почему).
    router.get('/admin/economy-audit', isSuperAdmin, (req, res) => {
        const limit = Math.min(200, Math.max(1, Number.parseInt(req.query.limit, 10) || 100));
        const entries = auditEntries(req, limit);
        res.render('admin/economy-audit', { user: req.user, entries, limit });
    });
};

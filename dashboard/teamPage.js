/**
 * Страница команды + админка маппинга ролей команды.
 *
 * Вынесено из dashboard/routes.js. Зависимости передаются явно.
 */
module.exports = function registerTeamRoutes({ router, guildDataPath, readJson, writeJson, settings, getCachedMembers, isSuperAdmin }) {
    const TEAM_DEFAULTS = {
        developer: { icon:'💻', name:'Разработчик', description:'Создаёт и развивает бота и сайт.', discordRoleNames:['Разработчик','Developer','Dev'] },
        staff_admin: { icon:'🛡️', name:'Админ стафа', description:'Управляет стафом и помогает администрации.', discordRoleNames:['Админ стафа','Staff Admin','Admin Staff'] },
        administrator: { icon:'👑', name:'Администратор', description:'Следит за сервером и помогает участникам.', discordRoleNames:['Администратор','Administrator','Admin'] },
        moderator: { icon:'🔨', name:'Модератор', description:'Следит за чатом и порядком на сервере.', discordRoleNames:['Модератор','Moderator','Mod'] },
        support: { icon:'💬', name:'Саппорт', description:'Помогает участникам и отвечает на вопросы.', discordRoleNames:['Саппорт','Support','Хелпер','Helper'] },
    };

    const ORDER = ['developer', 'staff_admin', 'administrator', 'moderator', 'support'];
    // Только владелец бота фиксирован глобально. Остальная команда настраивается
    // отдельно для каждого сервера в /admin/team или подтягивается по Discord-ролям.
    const FIXED_MEMBERS = {
        developer: [{ id: '629216255873908736', role: 'Разработчик / Владелец' }],
        staff_admin: [],
        administrator: [],
    };

    function normalizeNames(value, fallback) {
        const raw = Array.isArray(value) ? value : String(value || '').split(',');
        const names = [...new Set(raw.map((v) => String(v).trim()).filter(Boolean))];
        return names.length ? names : [...(fallback || [])];
    }

    function loadTeam(guildId) {
        const teamFile = guildDataPath(guildId, 'team.json');
        const teamData = readJson(teamFile, { roles: {} });
        if (!teamData.roles || typeof teamData.roles !== 'object') teamData.roles = {};

        for (const key of ORDER) {
            const defaults = TEAM_DEFAULTS[key];
            const r = (teamData.roles[key] && typeof teamData.roles[key] === 'object') ? teamData.roles[key] : {};
            r.icon = typeof r.icon === 'string' && r.icon.trim() ? r.icon.trim() : defaults.icon;
            r.name = typeof r.name === 'string' && r.name.trim() ? r.name.trim() : defaults.name;
            r.description = typeof r.description === 'string' && r.description.trim() ? r.description.trim() : defaults.description;
            r.discordRoleNames = normalizeNames(r.discordRoleNames, defaults.discordRoleNames);
            r.members = Array.isArray(r.members) ? r.members : [];
            // Фиксированные назначения не даём сломать конфигом.
            if (FIXED_MEMBERS[key]) r.members = FIXED_MEMBERS[key].map((m) => ({ ...m }));
            teamData.roles[key] = r;
        }

        // Сохраняем неизвестные роли, если они уже были в файле.
        for (const [key, value] of Object.entries(teamData.roles)) {
            if (ORDER.includes(key)) continue;
            if (!value || typeof value !== 'object') { delete teamData.roles[key]; continue; }
            value.icon = typeof value.icon === 'string' ? value.icon : '👤';
            value.name = typeof value.name === 'string' && value.name.trim() ? value.name.trim() : key;
            value.description = typeof value.description === 'string' ? value.description : '';
            value.discordRoleNames = normalizeNames(value.discordRoleNames, []);
            value.members = Array.isArray(value.members) ? value.members : [];
        }

        // Старые копии team.json в облаке могут содержать бывшего совладельца.
        // Вычищаем его из ручных назначений и сразу выталкиваем очищенный файл в облако.
        let sanitized = false;
        for (const role of Object.values(teamData.roles)) {
            if (!Array.isArray(role.members)) continue;
            const before = role.members.length;
            role.members = role.members.filter((m) => !settings.isBlockedFromAdmin(m && m.id));
            if (role.members.length !== before) sanitized = true;
        }
        if (sanitized) writeJson(teamFile, teamData);

        return { teamFile, teamData };
    }

    // Страница команды публичная: ссылка на неё есть на главной для всех посетителей.
    router.get('/team', async (req, res) => {
        const gid = String(req.gid || req.guildId || settings.defaultGuildId || settings.guildId);
        const { teamData } = loadTeam(gid);

        const client = global.discordClient;
        let guild = client?.guilds?.cache?.get(gid) || null;
        if (!guild && client && gid) {
            guild = await client.guilds.fetch(gid).catch(() => null);
        }
        if (guild) {
            try { await guild.roles.fetch(); } catch {}
            try { await guild.members.fetch(); } catch {}
        }

        const members = guild ? await getCachedMembers(guild.id).catch(() => []) : [];
        const memberById = new Map(members.map((m) => [String(m.id), m]));

        const order = ORDER.filter((key) => teamData.roles[key]);
        for (const key of Object.keys(teamData.roles)) {
            if (!order.includes(key)) order.push(key);
        }

        const usedIds = new Set();

        for (const key of order) {
            const roleData = teamData.roles[key] || {};
            const fixed = Array.isArray(roleData.members) ? roleData.members : [];
            roleData.members = [];

            // Фиксированные/ручные участники
            for (const member of fixed) {
                const id = String(member.id || '').trim();
                if (!id) continue;
                usedIds.add(id);
                const gm = memberById.get(id);
                let username = gm?.username || member.name || member.username || '';
                let displayName = gm?.displayName || member.name || member.username || '';
                let avatar = gm?.avatar || '';

                if ((!displayName || !avatar) && client && id) {
                    try {
                        const u = await client.users.fetch(id);
                        username = username || u.username || '';
                        displayName = displayName || u.globalName || u.username || '';
                        avatar = avatar || (typeof u.displayAvatarURL === 'function' ? u.displayAvatarURL({ size: 128, extension: 'png' }) : '');
                    } catch {}
                }

                roleData.members.push({
                    id,
                    username: username || id,
                    displayName: displayName || ('Пользователь ' + id.slice(-4)),
                    avatar: avatar || 'https://cdn.discordapp.com/embed/avatars/0.png',
                    role: member.role || roleData.name || 'Участник',
                    source: 'manual',
                });
            }

            // Автоподбор по Discord-ролям (developer/staff_admin фиксированные)
            const allowAuto = !['staff_admin', 'developer'].includes(key);
            const wanted = new Set((roleData.discordRoleNames || []).map((n) => String(n).toLowerCase().trim()).filter(Boolean));
            if (roleData.name) wanted.add(String(roleData.name).toLowerCase().trim());

            const matchesWanted = (roleName) => {
                const name = String(roleName || '').toLowerCase().trim();
                if (!name) return false;
                if (wanted.has(name)) return true;
                for (const w of wanted) {
                    if (!w) continue;
                    if (name === w) return true;
                    if (name.includes(w) || w.includes(name)) return true;
                }
                // доп. эвристики по ключевым словам
                if (key === 'administrator' && (name.includes('admin') || name.includes('админ'))) return true;
                if (key === 'moderator' && (name.includes('moder') || name.includes('модер'))) return true;
                if (key === 'support' && (name.includes('support') || name.includes('саппорт') || name.includes('хелпер') || name.includes('helper'))) return true;
                return false;
            };

            if (allowAuto && wanted.size > 0 && guild) {
                const discordRoles = (guild.roles.cache.filter
                    ? guild.roles.cache.filter((r) => matchesWanted(r.name))
                    : Array.from(guild.roles.cache.values()).filter((r) => matchesWanted(r.name)));
                for (const role of (Array.isArray(discordRoles) ? discordRoles : Array.from(discordRoles.values()))) {
                    const roleMembers = role.members?.cache
                        || (typeof role.members?.values === 'function' ? role.members : null);
                    const list = roleMembers
                        ? (Array.isArray(roleMembers) ? roleMembers : Array.from(roleMembers.values()))
                        : members.filter((m) => String(m.roles || '').split(',').map((s) => s.trim()).includes(role.name));
                    for (const gm of list) {
                        const id = String(gm.id);
                        if (usedIds.has(id) || gm.user?.bot || settings.isBlockedFromAdmin(id)) continue;
                        // Не дублируем владельца в других секциях, если он уже выставлен выше
                        if (id === settings.ownerId || settings.isBlockedFromAdmin(id)) continue;
                        usedIds.add(id);
                        const cached = memberById.get(id);
                        roleData.members.push({
                            id,
                            username: gm.user?.username || cached?.username || id,
                            displayName: gm.displayName || gm.user?.globalName || gm.user?.username || cached?.displayName || ('Пользователь ' + id.slice(-4)),
                            avatar: typeof gm.user?.displayAvatarURL === 'function'
                                ? gm.user.displayAvatarURL({ size: 128, extension: 'png' })
                                : (cached?.avatar || 'https://cdn.discordapp.com/embed/avatars/0.png'),
                            role: role.name,
                            source: 'discord',
                        });
                    }
                }
            }

            // Уникализация и сортировка
            const seen = new Set();
            roleData.members = roleData.members.filter((m) => {
                const id = String(m.id);
                if (!id || seen.has(id)) return false;
                seen.add(id);
                return true;
            }).sort((a, b) => String(a.displayName || a.username).localeCompare(String(b.displayName || b.username), 'ru'));
        }

        res.render('team', {
            user: req.user,
            team: teamData.roles,
            order,
        });
    });

    // ====== АДМИНКА: МАППИНГ РОЛЕЙ КОМАНДЫ ======
    router.get('/admin/team', isSuperAdmin, (req, res) => {
        const { teamData } = loadTeam(req.gid || req.guildId || settings.defaultGuildId);
        const order = ORDER.filter((key) => teamData.roles[key]);
        for (const key of Object.keys(teamData.roles)) {
            if (!order.includes(key)) order.push(key);
        }
        res.render('admin/team', {
            user: req.user,
            team: teamData.roles,
            order,
            fixedKeys: Object.keys(FIXED_MEMBERS),
            saved: req.query.saved === '1',
            error: req.query.error ? String(req.query.error) : '',
        });
    });

    router.post('/api/admin/team', isSuperAdmin, (req, res) => {
        try {
            const { teamFile, teamData } = loadTeam(req.gid || req.guildId || settings.defaultGuildId);
            const body = req.body || {};

            for (const key of ORDER) {
                const role = teamData.roles[key] || (teamData.roles[key] = {});
                const defaults = TEAM_DEFAULTS[key];

                const icon = String(body['roles[' + key + '][icon]'] ?? body[key + '_icon'] ?? '').trim();
                const name = String(body['roles[' + key + '][name]'] ?? body[key + '_name'] ?? '').trim();
                const description = String(body['roles[' + key + '][description]'] ?? body[key + '_description'] ?? '').trim();
                const namesRaw = body['roles[' + key + '][discordRoleNames]'] ?? body[key + '_discordRoleNames'] ?? '';

                role.icon = icon || defaults.icon;
                role.name = name || defaults.name;
                role.description = description || defaults.description;
                role.discordRoleNames = normalizeNames(namesRaw, defaults.discordRoleNames);

                if (FIXED_MEMBERS[key]) {
                    role.members = FIXED_MEMBERS[key].map((m) => ({ ...m }));
                } else {
                    // Ручные участники: одна строка = id | подпись (необязательно)
                    const manualRaw = body['roles[' + key + '][manualMembers]'] ?? body[key + '_manualMembers'] ?? '';
                    const lines = String(manualRaw).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
                    const members = [];
                    for (const line of lines) {
                        const parts = line.split('|').map((p) => p.trim());
                        const id = parts[0] || '';
                        if (!/^\d{5,25}$/.test(id) || settings.isBlockedFromAdmin(id)) continue;
                        const member = { id };
                        if (parts[1]) member.role = parts[1];
                        if (parts[2]) member.name = parts[2];
                        members.push(member);
                    }
                    role.members = members;
                }
            }

            writeJson(teamFile, teamData);
            return res.redirect('/admin/team?saved=1');
        } catch (error) {
            console.error('Не удалось сохранить team.json:', error);
            return res.redirect('/admin/team?error=' + encodeURIComponent('Не удалось сохранить настройки'));
        }
    });
};

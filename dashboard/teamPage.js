/**
 * Страница команды.
 *
 * Вынесена из dashboard/routes.js, чтобы большой файл маршрутов не разрастался.
 * Зависимости передаются явно — без циклических require.
 */
module.exports = function registerTeamRoutes({ router, dataPath, readJson, settings, getCachedMembers }) {
    // Страница команды публичная: ссылка на неё есть на главной для всех посетителей.
    router.get('/team', async (req, res) => {
        const teamFile = dataPath('team.json');
        const teamData = readJson(teamFile, { roles: {} });
        if (!teamData.roles || typeof teamData.roles !== 'object') teamData.roles = {};
    
        const defaultsByKey = {
            developer: { icon:'\u{1F4BB}', name:'\u0420\u0430\u0437\u0440\u0430\u0431\u043E\u0442\u0447\u0438\u043A', description:'\u0421\u043E\u0437\u0434\u0430\u0451\u0442 \u0438 \u0440\u0430\u0437\u0432\u0438\u0432\u0430\u0435\u0442 \u0431\u043E\u0442\u0430 \u0438 \u0441\u0430\u0439\u0442.', discordRoleNames:['\u0420\u0430\u0437\u0440\u0430\u0431\u043E\u0442\u0447\u0438\u043A','Developer','Dev'] },
            staff_admin: { icon:'\u{1F6E1}\uFE0F', name:'\u0410\u0434\u043C\u0438\u043D \u0441\u0442\u0430\u0444\u0430', description:'\u0423\u043F\u0440\u0430\u0432\u043B\u044F\u0435\u0442 \u0441\u0442\u0430\u0444\u043E\u043C \u0438 \u043F\u043E\u043C\u043E\u0433\u0430\u0435\u0442 \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u0438.', discordRoleNames:['\u0410\u0434\u043C\u0438\u043D \u0441\u0442\u0430\u0444\u0430','Staff Admin','Admin Staff'] },
            administrator: { icon:'\u{1F451}', name:'\u0410\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440', description:'\u0421\u043B\u0435\u0434\u0438\u0442 \u0437\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u043E\u043C \u0438 \u043F\u043E\u043C\u043E\u0433\u0430\u0435\u0442 \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0430\u043C.', discordRoleNames:['\u0410\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440','Administrator','Admin'] },
            moderator: { icon:'\u{1F528}', name:'\u041C\u043E\u0434\u0435\u0440\u0430\u0442\u043E\u0440', description:'\u0421\u043B\u0435\u0434\u0438\u0442 \u0437\u0430 \u0447\u0430\u0442\u043E\u043C \u0438 \u043F\u043E\u0440\u044F\u0434\u043A\u043E\u043C \u043D\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0435.', discordRoleNames:['\u041C\u043E\u0434\u0435\u0440\u0430\u0442\u043E\u0440','Moderator','Mod'] },
            support: { icon:'\u{1F4AC}', name:'\u0421\u0430\u043F\u043F\u043E\u0440\u0442', description:'\u041F\u043E\u043C\u043E\u0433\u0430\u0435\u0442 \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0430\u043C \u0438 \u043E\u0442\u0432\u0435\u0447\u0430\u0435\u0442 \u043D\u0430 \u0432\u043E\u043F\u0440\u043E\u0441\u044B.', discordRoleNames:['\u0421\u0430\u043F\u043F\u043E\u0440\u0442','Support','\u0425\u0435\u043B\u043F\u0435\u0440','Helper'] },
        };
    
        const ensureRole = (key, defaults) => {
            if (!teamData.roles[key] || typeof teamData.roles[key] !== 'object') teamData.roles[key] = {};
            const r = teamData.roles[key];
            r.icon = defaults.icon;
            r.name = defaults.name;
            r.description = defaults.description;
            const existing = Array.isArray(r.discordRoleNames) ? r.discordRoleNames.filter(Boolean) : [];
            const merged = [...new Set([...existing, ...(defaults.discordRoleNames || [])].map(v => String(v).trim()).filter(Boolean))];
            r.discordRoleNames = merged.length ? merged : (defaults.discordRoleNames || []);
            r.members = Array.isArray(r.members) ? r.members : [];
            return r;
        };
    
        // \u0424\u0438\u043A\u0441\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u044B\u0435 \u043D\u0430\u0437\u043D\u0430\u0447\u0435\u043D\u0438\u044F
        const devRole = ensureRole('developer', defaultsByKey.developer);
        devRole.members = [{ id: '629216255873908736', role: '\u0420\u0430\u0437\u0440\u0430\u0431\u043E\u0442\u0447\u0438\u043A / \u0412\u043B\u0430\u0434\u0435\u043B\u0435\u0446' }];
    
        const staffRole = ensureRole('staff_admin', defaultsByKey.staff_admin);
        staffRole.members = [{ id: '1091889146265604117', role: '\u0410\u0434\u043C\u0438\u043D \u0441\u0442\u0430\u0444\u0430', name: 'Endymoon1' }];
    
        const adminRole = ensureRole('administrator', defaultsByKey.administrator);
        adminRole.members = [{ id: '640522169037619220', role: '\u0410\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440' }];
    
        ensureRole('moderator', defaultsByKey.moderator);
        ensureRole('support', defaultsByKey.support);
    
        const client = global.discordClient;
        let guild = client?.guilds?.cache?.get(settings.guildId) || null;
        if (!guild && client && settings.guildId) {
            guild = await client.guilds.fetch(settings.guildId).catch(() => null);
        }
        if (guild) {
            try { await guild.roles.fetch(); } catch {}
            try { await guild.members.fetch(); } catch {}
        }
    
        const members = guild ? await getCachedMembers(guild.id).catch(() => []) : [];
        const memberById = new Map(members.map((m) => [String(m.id), m]));
    
        const order = ['developer', 'staff_admin', 'administrator', 'moderator', 'support']
            .filter((key) => teamData.roles[key]);
        for (const key of Object.keys(teamData.roles)) {
            if (!order.includes(key)) order.push(key);
        }
    
        const usedIds = new Set();
    
        for (const key of order) {
            const roleData = teamData.roles[key] || {};
            const fixed = Array.isArray(roleData.members) ? roleData.members : [];
            roleData.members = [];
    
            // \u0424\u0438\u043A\u0441\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u044B\u0435 \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0438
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
                    displayName: displayName || ('\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C ' + id.slice(-4)),
                    avatar: avatar || 'https://cdn.discordapp.com/embed/avatars/0.png',
                    role: member.role || roleData.name || '\u0423\u0447\u0430\u0441\u0442\u043D\u0438\u043A',
                    source: 'manual',
                });
            }
    
            // \u0410\u0432\u0442\u043E\u043F\u043E\u0434\u0431\u043E\u0440 \u043F\u043E Discord-\u0440\u043E\u043B\u044F\u043C (developer/staff_admin \u0444\u0438\u043A\u0441\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u044B\u0435)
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
                // \u0434\u043E\u043F. \u044D\u0432\u0440\u0438\u0441\u0442\u0438\u043A\u0438 \u043F\u043E \u043A\u043B\u044E\u0447\u0435\u0432\u044B\u043C \u0441\u043B\u043E\u0432\u0430\u043C
                if (key === 'administrator' && (name.includes('admin') || name.includes('\u0430\u0434\u043C\u0438\u043D'))) return true;
                if (key === 'moderator' && (name.includes('moder') || name.includes('\u043C\u043E\u0434\u0435\u0440'))) return true;
                if (key === 'support' && (name.includes('support') || name.includes('\u0441\u0430\u043F\u043F\u043E\u0440\u0442') || name.includes('\u0445\u0435\u043B\u043F\u0435\u0440') || name.includes('helper'))) return true;
                return false;
            };
    
            if (allowAuto && wanted.size > 0 && guild) {
                const discordRoles = guild.roles.cache.filter((r) => matchesWanted(r.name));
                for (const role of discordRoles.values()) {
                    for (const gm of role.members.values()) {
                        const id = String(gm.id);
                        if (usedIds.has(id) || gm.user?.bot) continue;
                        // \u041D\u0435 \u0434\u0443\u0431\u043B\u0438\u0440\u0443\u0435\u043C \u0432\u043B\u0430\u0434\u0435\u043B\u044C\u0446\u0430/\u0430\u0434\u043C\u0438\u043D\u0430 \u0441\u0442\u0430\u0444\u0430 \u0432 \u0434\u0440\u0443\u0433\u0438\u0445 \u0441\u0435\u043A\u0446\u0438\u044F\u0445, \u0435\u0441\u043B\u0438 \u043E\u043D\u0438 \u0443\u0436\u0435 \u0432\u044B\u0441\u0442\u0430\u0432\u043B\u0435\u043D\u044B \u0432\u044B\u0448\u0435
                        if (id === '629216255873908736' || id === '1091889146265604117') continue;
                        usedIds.add(id);
                        const cached = memberById.get(id);
                        roleData.members.push({
                            id,
                            username: gm.user?.username || cached?.username || id,
                            displayName: gm.displayName || gm.user?.globalName || gm.user?.username || cached?.displayName || ('\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C ' + id.slice(-4)),
                            avatar: typeof gm.user?.displayAvatarURL === 'function'
                                ? gm.user.displayAvatarURL({ size: 128, extension: 'png' })
                                : (cached?.avatar || 'https://cdn.discordapp.com/embed/avatars/0.png'),
                            role: role.name,
                            source: 'discord',
                        });
                    }
                }
            }
    
            // \u0423\u043D\u0438\u043A\u0430\u043B\u0438\u0437\u0430\u0446\u0438\u044F \u0438 \u0441\u043E\u0440\u0442\u0438\u0440\u043E\u0432\u043A\u0430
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
};

/**
 * Магазин: покупка предметов, ролей и косметики.
 *
 * Вынесено из dashboard/routes.js. Зависимости передаются явно.
 */
module.exports = function registerShopRoutes({ router, isAuthenticated, shopManager, economyManager, cosmeticRoles, settings }) {
    function eco(req){ return economyManager.forGuild(req.guildId || settings.defaultGuildId || settings.guildId); }
    function shop(req){ return shopManager.forGuild ? shopManager.forGuild(req.guildId || settings.defaultGuildId || settings.guildId) : shopManager; }
    function cosmetics(req){ return cosmeticRoles.forGuild ? cosmeticRoles.forGuild(req.guildId || settings.defaultGuildId || settings.guildId) : cosmeticRoles; }
    router.post('/api/shop/buy', isAuthenticated, (req, res) => {
        const userId = req.user.id;
        const item = shop(req).getItem(req.body.itemId);
        if (!item) return res.redirect('/shop?error=Товар не найден');
    
        // Атомарно: либо списали и выдали, либо не хватило денег.
        if (!eco(req).trySpend(userId, item.price)) {
            return res.redirect('/shop?error=Недостаточно средств');
        }
    
        try {
            eco(req).addToInventory(userId, {
                id: item.id,
                name: item.name,
                price: item.price,
                purchasedAt: new Date().toISOString(),
            });
        } catch (error) {
            eco(req).addBalance(userId, item.price);
            console.error('Не удалось выдать предмет:', error);
            return res.redirect('/shop?error=Ошибка выдачи предмета');
        }
    
        res.redirect('/shop?success=Покупка успешна');
    });
    
    router.post('/api/shop/buy-role', isAuthenticated, async (req, res) => {
        try {
            const { roleId } = req.body;
            const userId = req.user.id;
    
            const roleData = shopManager.getRole(roleId);
            if (!roleData) {
                if ((req.headers.accept||'').includes('application/json')) return res.json({ success: false, error: 'Роль не найдена в магазине' });
                return res.redirect('/shop?error=' + encodeURIComponent('Роль не найдена в магазине'));
            }
            
            const guildId = req.guildId || settings.defaultGuildId || settings.guildId;
            const guild = global.discordClient?.guilds.cache.get(guildId);
            if (!guild) {
                if ((req.headers.accept||'').includes('application/json')) return res.json({ success: false, error: 'Сервер не найден' });
                return res.redirect('/shop?error=' + encodeURIComponent('Сервер не найден'));
            }
            
            const member = await guild.members.fetch(userId).catch(() => null);
            if (!member) {
                if ((req.headers.accept||'').includes('application/json')) return res.json({ success: false, error: 'Пользователь не найден' });
                return res.redirect('/shop?error=' + encodeURIComponent('Пользователь не найден'));
            }
            
            const role = await guild.roles.fetch(roleId).catch(() => null);
            if (!role) {
                if ((req.headers.accept||'').includes('application/json')) return res.json({ success: false, error: 'Роль не найдена на сервере' });
                return res.redirect('/shop?error=' + encodeURIComponent('Роль не найдена на сервере'));
            }
            
            if (member.roles.cache.has(roleId)) {
                if ((req.headers.accept||'').includes('application/json')) return res.json({ success: false, error: 'У вас уже есть эта роль!' });
                return res.redirect('/shop?error=' + encodeURIComponent('У вас уже есть эта роль!'));
            }
    
            // Списываем до выдачи, но при ошибке возвращаем деньги.
            if (!eco(req).trySpend(userId, roleData.price)) {
                if ((req.headers.accept||'').includes('application/json')) return res.json({ success: false, error: `Недостаточно средств! Нужно ${roleData.price} монет` });
                return res.redirect('/shop?error=' + encodeURIComponent('Недостаточно средств! Нужно ' + roleData.price + ' монет'));
            }
    
            try {
                await member.roles.add(role);
            } catch (error) {
                eco(req).addBalance(userId, roleData.price);
                throw error;
            }
    
            const wantsJson = (req.headers.accept || '').includes('application/json') || req.xhr;
            if (wantsJson) return res.json({ success: true, message: `Вы купили роль ${role.name} за ${roleData.price} монет!` });
            return res.redirect('/shop?bought=' + encodeURIComponent(role.name));
            
        } catch (error) {
            console.error('Ошибка покупки роли:', error);
            if ((req.headers.accept||'').includes('application/json')) return res.json({ success: false, error: 'Ошибка сервера: ' + error.message });
            return res.redirect('/shop?error=' + encodeURIComponent('Ошибка сервера'));
        }
    });
    
    async function ensureManagedRole(guild, { roleId, name, color, reason }) {
        let role = roleId ? guild.roles.cache.get(roleId) || await guild.roles.fetch(roleId).catch(() => null) : null;
        if (!role && name) {
            role = guild.roles.cache.find((r) => r.name === name) || null;
        }
        if (role) {
            // Обновляем имя/цвет, если роль уже наша.
            const patch = {};
            if (name && role.name !== name) patch.name = name;
            if (Number.isFinite(color) && role.color !== color) patch.color = color;
            if (Object.keys(patch).length) {
                await role.edit({ ...patch, reason: reason || 'Обновление косметической роли' }).catch(() => {});
            }
            return role;
        }
    
        return guild.roles.create({
            name,
            color,
            reason: reason || 'Покупка косметической роли',
            mentionable: false,
        });
    }
    
    router.post('/api/shop/buy-cosmetic-role', isAuthenticated, async (req, res) => {
        try {
            const userId = String(req.user.id);
            const planId = String(req.body.planId || '').trim();
            const plan = cosmetics(req).getPlan(planId);
            if (!plan) return res.status(400).json({ success: false, error: 'Тариф не найден' });
    
            const guild = global.discordClient?.guilds.cache.get(req.guildId || settings.defaultGuildId || settings.guildId);
            if (!guild) return res.status(500).json({ success: false, error: 'Сервер Discord не найден' });
            const member = await guild.members.fetch(userId).catch(() => null);
            if (!member) return res.status(404).json({ success: false, error: 'Участник не найден на сервере' });
    
            const active = cosmetics(req).getActivePurchase(userId, planId);
            const price = plan.price;
            if (!eco(req).trySpend(userId, price)) {
                return res.status(400).json({ success: false, error: `Недостаточно монет. Нужно ${price.toLocaleString('ru-RU')}` });
            }
    
            let role;
            try {
                role = await ensureManagedRole(guild, {
                    roleId: active?.roleId,
                    name: plan.emoji + ' ' + plan.name,
                    color: plan.color,
                    reason: 'Магазин: косметическая роль',
                });
                await member.roles.add(role, 'Магазин: покупка/продление косметической роли');
            } catch (error) {
                eco(req).addBalance(userId, price);
                throw error;
            }
    
            const base = active ? new Date(active.expiresAt).getTime() : Date.now();
            const expiresAt = new Date(Math.max(base, Date.now()) + cosmetics(req).MONTH_MS).toISOString();
            cosmetics(req).setPurchase(userId, {
                planId: plan.id,
                roleId: role.id,
                roleName: role.name,
                price,
                boughtAt: active?.boughtAt || new Date().toISOString(),
                renewedAt: new Date().toISOString(),
                expiresAt,
            });
    
            return res.json({
                success: true,
                message: active
                    ? `Роль "${plan.name}" продлена на 30 дней.`
                    : `Роль "${plan.name}" куплена на 30 дней!`,
                expiresAt,
                balance: eco(req).getUserBalance(userId),
            });
        } catch (error) {
            console.error('Ошибка покупки косметической роли:', error);
            return res.status(500).json({ success: false, error: 'Ошибка сервера: ' + error.message });
        }
    });
    
    router.post('/api/shop/buy-personal-role', isAuthenticated, async (req, res) => {
        try {
            const userId = String(req.user.id);
            const name = cosmetics(req).sanitizeRoleName(req.body.name);
            const color = cosmetics(req).parseHexColor(req.body.color);
            if (!name || name.length < 2) {
                return res.status(400).json({ success: false, error: 'Название роли: 2–24 символа' });
            }
            if (color === null) {
                return res.status(400).json({ success: false, error: 'Выбери корректный цвет' });
            }
    
            const guild = global.discordClient?.guilds.cache.get(req.guildId || settings.defaultGuildId || settings.guildId);
            if (!guild) return res.status(500).json({ success: false, error: 'Сервер Discord не найден' });
            const member = await guild.members.fetch(userId).catch(() => null);
            if (!member) return res.status(404).json({ success: false, error: 'Участник не найден на сервере' });
    
            const active = cosmetics(req).getActivePersonal(userId);
            const price = cosmetics(req).PERSONAL_PRICE;
            if (!eco(req).trySpend(userId, price)) {
                return res.status(400).json({ success: false, error: `Недостаточно монет. Нужно ${price.toLocaleString('ru-RU')}` });
            }
    
            const roleName = '✦ ' + name;
            let role;
            try {
                role = await ensureManagedRole(guild, {
                    roleId: active?.roleId,
                    name: roleName,
                    color,
                    reason: 'Магазин: личная роль',
                });
                await member.roles.add(role, 'Магазин: личная роль');
            } catch (error) {
                eco(req).addBalance(userId, price);
                throw error;
            }
    
            const base = active ? new Date(active.expiresAt).getTime() : Date.now();
            const expiresAt = new Date(Math.max(base, Date.now()) + cosmetics(req).PERSONAL_DURATION_MS).toISOString();
            cosmetics(req).setPersonal(userId, {
                roleId: role.id,
                name: roleName,
                color,
                price,
                boughtAt: active?.boughtAt || new Date().toISOString(),
                renewedAt: new Date().toISOString(),
                expiresAt,
            });
    
            return res.json({
                success: true,
                message: active ? 'Личная роль продлена на 30 дней.' : 'Личная роль создана и выдана на 30 дней!',
                expiresAt,
                balance: eco(req).getUserBalance(userId),
                role: { id: role.id, name: role.name, color: cosmeticRoles.colorHex(color) },
            });
        } catch (error) {
            console.error('Ошибка покупки личной роли:', error);
            return res.status(500).json({ success: false, error: 'Ошибка сервера: ' + error.message });
        }
    });
};

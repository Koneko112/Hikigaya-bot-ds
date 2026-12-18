/**
 * Сайт: фон, картинки профиля и роли сайта.
 *
 * Вынесено из dashboard/routes.js. Зависимости передаются явно.
 */
module.exports = function registerSiteRoutes({
    router, multer, fs, path, cloud, settings, siteSettings, hasPermission,
    uploadPath, resolveUploadPath, toStoredPath,
    loadSiteRoles, saveSiteRoles, statusForUser,
}) {
    // ============= ФОН САЙТА =============
    const IMAGE_TYPES = {
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.png': 'image/png',
        '.webp': 'image/webp',
        '.gif': 'image/gif',
    };
    
    function requireUserApi(req, res, next) {
        if (req.isAuthenticated()) return next();
        return res.status(401).json({ success: false, error: 'Войди через Discord' });
    }
    
    function requireSuperAdminApi(req, res, next) {
        if (!req.isAuthenticated()) {
            return res.status(401).json({ success: false, error: 'Войди через Discord' });
        }
        if (settings.isAdmin(req.user.id) || hasPermission(req.user.id, 'admin')) return next();
        return res.status(403).json({ success: false, error: 'Недостаточно прав' });
    }
    
    const imageStorage = multer.diskStorage({
        destination: (req, file, cb) => {
            const dir = uploadPath('site');
            fs.mkdirSync(dir, { recursive: true });
            cb(null, dir);
        },
        filename: (req, file, cb) => {
            const ext = path.extname(file.originalname).toLowerCase();
            cb(null, `bg-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`);
        }
    });
    
    function imageFileFilter(req, file, cb) {
        const allowed = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];
        const ext = path.extname(file.originalname).toLowerCase();
        if (/^image\//.test(file.mimetype) && allowed.includes(ext)) {
            cb(null, true);
        } else {
            cb(new Error('Нужна картинка JPG, PNG, WEBP или GIF'), false);
        }
    }
    
    const imageUpload = multer({
        storage: imageStorage,
        fileFilter: imageFileFilter,
        limits: { fileSize: 12 * 1024 * 1024 }
    });
    
    // Иконка и баннер профиля приходят двумя файлами в одной форме.
    const profileUpload = multer({
        storage: imageStorage,
        fileFilter: imageFileFilter,
        limits: { fileSize: 12 * 1024 * 1024 }
    });
    
    /** Отдаём браузеру картинку фона: личную, а если её нет — общую. */
    router.get('/site/background', async (req, res) => {
        const userId = req.isAuthenticated() ? String(req.user.id) : '';
        const personal = userId ? siteSettings.getUserBackground(userId) : null;
        const candidates = [];
        if (personal) candidates.push({ bg: personal, isPersonal: true });
        candidates.push({ bg: siteSettings.getGlobalBackground(), isPersonal: false });
    
        for (const { bg, isPersonal } of candidates) {
            if (!bg.fileKey && !bg.filePath) continue;
    
            if (bg.fileKey && cloud.enabled && cloud.isReady()) {
                try {
                    const buffer = await cloud.downloadSiteAsset(bg.fileKey);
                    const ext = path.extname(bg.fileKey).toLowerCase();
                    res.set('Content-Type', IMAGE_TYPES[ext] || 'application/octet-stream');
                    res.set('Cache-Control', isPersonal ? 'private, max-age=3600' : 'public, max-age=86400');
                    return res.send(buffer);
                } catch (error) {
                    console.error('Не удалось отдать фон из облака:', error.message);
                }
            }
    
            if (bg.filePath) {
                const local = resolveUploadPath(bg.filePath);
                if (local && fs.existsSync(local)) {
                    res.set('Cache-Control', isPersonal ? 'private, max-age=3600' : 'public, max-age=86400');
                    return res.sendFile(local);
                }
            }
        }
    
        return res.status(404).end();
    });
    
    function overlayFromRequest(req, previous) {
        const raw = Number(req.body.overlay);
        if (Number.isFinite(raw)) return Math.min(0.92, Math.max(0, raw / 100));
        if (previous && Number.isFinite(Number(previous.overlay))) return Number(previous.overlay);
        return 0.55;
    }
    
    function removePreviousAsset(previous) {
        if (!previous) return;
    
        if (previous.fileKey && cloud.enabled && cloud.isReady()) {
            cloud.deleteSiteAsset(previous.fileKey);
        }
    
        if (previous.filePath) {
            const local = resolveUploadPath(previous.filePath);
            if (local && fs.existsSync(local)) {
                try { fs.unlinkSync(local); } catch {}
            }
        }
    }
    
    async function saveBackground(req, res, scope) {
        const isGlobal = scope.kind === 'global';
        const previous = isGlobal
            ? siteSettings.getGlobalBackground()
            : siteSettings.getUserBackground(scope.id);
        const overlay = overlayFromRequest(req, previous);
        const url = String(req.body.url || '').trim();
    
        const apply = (patch) => (
            isGlobal ? siteSettings.setGlobalBackground(patch) : siteSettings.setUserBackground(scope.id, patch)
        );
    
        try {
            if (req.file) {
                const key = `_site/${isGlobal ? 'all' : 'u' + scope.id}-${req.file.filename}`;
                if (cloud.enabled && cloud.isReady()) {
                    await cloud.uploadSiteAsset(req.file.path, key);
                    try { fs.unlinkSync(req.file.path); } catch {}
                    apply({ fileKey: key, filePath: '', url: '', overlay });
                } else {
                    apply({ filePath: toStoredPath(req.file.path), fileKey: '', url: '', overlay });
                }
    
                if (previous && previous.fileKey && previous.fileKey !== key) {
                    removePreviousAsset(previous);
                }
                return res.json({ success: true });
            }
    
            if (url) {
                if (!/^https?:\/\//i.test(url)) {
                    return res.status(400).json({ success: false, error: 'Ссылка должна начинаться с http:// или https://' });
                }
                apply({ url, fileKey: '', filePath: '', overlay });
                removePreviousAsset(previous);
                return res.json({ success: true });
            }
    
            // Ни файла, ни ссылки — меняем затемнение у текущего фона.
            // Личный фон без картинки не создаём, иначе он перекроет общий пустотой.
            const hasPreviousImage = previous && (previous.fileKey || previous.filePath || previous.url);
            if (!isGlobal && !hasPreviousImage) {
                return res.status(400).json({ success: false, error: 'Сначала выбери картинку или укажи ссылку' });
            }
    
            apply({ overlay });
            return res.json({ success: true });
        } catch (error) {
            console.error('Не удалось сохранить фон сайта:', error);
            return res.status(500).json({ success: false, error: 'Не удалось сохранить фон' });
        }
    }
    
    function handleBackgroundUpload(req, res, scopeFactory) {
        imageUpload.single('background')(req, res, async (uploadError) => {
            if (uploadError) {
                return res.status(400).json({ success: false, error: uploadError.message });
            }
            const scope = scopeFactory(req);
            if (!scope) return res.status(401).json({ success: false, error: 'Войди через Discord' });
            return saveBackground(req, res, scope);
        });
    }
    
    function removeBackground(res, scope) {
        const isGlobal = scope.kind === 'global';
        const previous = isGlobal
            ? siteSettings.getGlobalBackground()
            : siteSettings.getUserBackground(scope.id);
    
        if (isGlobal) siteSettings.resetGlobalBackground();
        else siteSettings.resetUserBackground(scope.id);
    
        removePreviousAsset(previous);
        return res.json({ success: true });
    }
    
    // Личный фон — доступен любому вошедшему пользователю.
    router.post('/api/site/background', requireUserApi, (req, res) => {
        handleBackgroundUpload(req, res, () => ({ kind: 'user', id: String(req.user.id) }));
    });
    
    router.post('/api/site/background/remove', requireUserApi, (req, res) => {
        removeBackground(res, { kind: 'user', id: String(req.user.id) });
    });
    
    // Фон по умолчанию для всего сайта — только админ.
    router.post('/admin/site/background', requireSuperAdminApi, (req, res) => {
        handleBackgroundUpload(req, res, () => ({ kind: 'global' }));
    });
    
    router.post('/admin/site/background/remove', requireSuperAdminApi, (req, res) => {
        removeBackground(res, { kind: 'global' });
    });
    
    // ============= ЛИЧНЫЙ ПРОФИЛЬ: ИКОНКА, БАННЕР, АКЦЕНТ =============
    
    /** Отдаём картинку профиля из облака или с диска. */
    router.get('/site/profile-image/:userId/:kind', async (req, res) => {
        const userId = String(req.params.userId || '');
        const kind = req.params.kind;
        if (!/^\d{10,25}$/.test(userId) || (kind !== 'icon' && kind !== 'banner')) {
            return res.status(404).end();
        }
    
        const image = siteSettings.getProfile(userId)[kind];
        if (!image || !siteSettings.hasImage(image)) return res.status(404).end();
    
        try {
            if (image.fileKey && cloud.enabled && cloud.isReady()) {
                const buffer = await cloud.downloadSiteAsset(image.fileKey);
                const ext = path.extname(image.fileKey).toLowerCase();
                res.set('Content-Type', IMAGE_TYPES[ext] || 'application/octet-stream');
                res.set('Cache-Control', 'public, max-age=86400');
                return res.send(buffer);
            }
    
            if (image.filePath) {
                const local = resolveUploadPath(image.filePath);
                if (local && fs.existsSync(local)) {
                    res.set('Cache-Control', 'public, max-age=86400');
                    return res.sendFile(local);
                }
            }
        } catch (error) {
            console.error('Не удалось отдать картинку профиля:', error.message);
        }
    
        return res.status(404).end();
    });
    
    function removeProfileAsset(previous) {
        if (!previous) return;
        if (previous.fileKey && cloud.enabled && cloud.isReady()) {
            cloud.deleteSiteAsset(previous.fileKey);
        }
        if (previous.filePath) {
            const local = resolveUploadPath(previous.filePath);
            if (local && fs.existsSync(local)) {
                try { fs.unlinkSync(local); } catch {}
            }
        }
    }
    
    async function storeProfileImage(req, file, userId, kind) {
        const safeName = `${kind}-${file.filename}`;
        const key = `_site/profile/u${userId}-${safeName}`;
    
        if (cloud.enabled && cloud.isReady()) {
            await cloud.uploadSiteAsset(file.path, key);
            try { fs.unlinkSync(file.path); } catch {}
            return { fileKey: key, filePath: '', url: '' };
        }
    
        return { fileKey: '', filePath: toStoredPath(file.path), url: '' };
    }
    
    function profilePayload(userId) {
        const profile = siteSettings.getProfile(userId);
        return {
            title: profile.title,
            tagline: profile.tagline,
            accent: profile.accent,
            icon: siteSettings.getProfileImageUrl(userId, 'icon'),
            banner: siteSettings.getProfileImageUrl(userId, 'banner'),
        };
    }
    
    async function saveProfile(req, res, userId) {
        const targetId = String(userId);
        const current = siteSettings.getProfile(targetId);
        const body = req.body || {};
        const files = req.files || {};
        const patch = {};
    
        if (body.title !== undefined) patch.title = body.title;
        if (body.tagline !== undefined) patch.tagline = body.tagline;
        if (body.accent !== undefined) patch.accent = body.accent;
    
        try {
            for (const kind of ['icon', 'banner']) {
                const file = Array.isArray(files[kind]) ? files[kind][0] : null;
                const removeFlag = body[`remove${kind === 'icon' ? 'Icon' : 'Banner'}`];
                const removing = removeFlag === '1' || removeFlag === 'on' || removeFlag === true;
                const url = String(body[`${kind}Url`] || '').trim();
    
                if (file) {
                    patch[kind] = await storeProfileImage(req, file, targetId, kind);
                } else if (url) {
                    if (!/^https?:\/\//i.test(url)) {
                        return res.status(400).json({
                            success: false,
                            error: 'Ссылка на картинку должна начинаться с http:// или https://',
                        });
                    }
                    patch[kind] = { url, fileKey: '', filePath: '' };
                } else if (removing) {
                    patch[kind] = { url: '', fileKey: '', filePath: '' };
                }
            }
    
            const next = siteSettings.setProfile(targetId, patch);
    
            for (const kind of Object.keys(patch)) {
                if (kind !== 'icon' && kind !== 'banner') continue;
                const before = current[kind];
                const after = next[kind];
                const changed = before.fileKey !== after.fileKey || before.filePath !== after.filePath;
                if (changed) removeProfileAsset(before);
            }
    
            return res.json({ success: true, profile: profilePayload(targetId) });
        } catch (error) {
            console.error('Не удалось сохранить профиль:', error);
            return res.status(500).json({ success: false, error: 'Не удалось сохранить профиль' });
        }
    }
    
    function handleProfileSave(req, res, userId) {
        profileUpload.fields([
            { name: 'icon', maxCount: 1 },
            { name: 'banner', maxCount: 1 },
        ])(req, res, async (uploadError) => {
            if (uploadError) {
                return res.status(400).json({ success: false, error: uploadError.message });
            }
            return saveProfile(req, res, userId);
        });
    }
    
    // Свой профиль — любому вошедшему.
    router.post('/api/site/profile', requireUserApi, (req, res) => {
        handleProfileSave(req, res, String(req.user.id));
    });
    
    // Чужой профиль — только владельцу или роли сайта с правом admin.
    router.post('/api/admin/site/profile/:userId', requireSuperAdminApi, (req, res) => {
        const userId = String(req.params.userId || '');
        if (!/^\d{5,25}$/.test(userId)) {
            return res.status(400).json({ success: false, error: 'Некорректный ID пользователя' });
        }
        handleProfileSave(req, res, userId);
    });
    
    // Роли сайта участника: чекбоксами из его профиля.
    router.post('/api/admin/users/:userId/site-roles', requireSuperAdminApi, (req, res) => {
        const userId = String(req.params.userId || '');
        if (!/^\d{5,25}$/.test(userId)) {
            return res.status(400).json({ success: false, error: 'Некорректный ID пользователя' });
        }
    
        const data = loadSiteRoles();
        const validIds = new Set(data.roles.map((role) => String(role.id)));
        const raw = Array.isArray(req.body.roleIds) ? req.body.roleIds : String(req.body.roleIds || '').split(',');
        const roleIds = Array.from(new Set(
            raw.map((roleId) => String(roleId).trim()).filter((roleId) => validIds.has(roleId))
        ));
    
        if (roleIds.length) data.users[userId] = roleIds;
        else delete data.users[userId];
        saveSiteRoles(data);
    
        return res.json({
            success: true,
            roleIds,
            status: statusForUser(userId, data),
        });
    });
};

// Shared Admin Crypto Configuration, Per-Item Save & Real-Time Notification Module
(function () {
    function compressQrImage(file, callback) {
        const reader = new FileReader();
        reader.onload = function (e) {
            const img = new Image();
            img.onload = function () {
                const canvas = document.createElement('canvas');
                const maxDim = 420;
                let w = img.width, h = img.height;
                if (w > h && w > maxDim) { h = Math.round(h * maxDim / w); w = maxDim; }
                else if (h >= w && h > maxDim) { w = Math.round(w * maxDim / h); h = maxDim; }
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, w, h);
                ctx.drawImage(img, 0, 0, w, h);
                callback(canvas.toDataURL('image/png'));
            };
            img.src = e.target.result;
        };
        reader.readAsDataURL(file);
    }

    function escapeAttr(val) {
        return String(val || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    function showQuickAdminNotice(message, isError = false) {
        let el = document.getElementById('admin-save-toast');
        if (!el) {
            el = document.createElement('div');
            el.id = 'admin-save-toast';
            el.style.cssText = 'position:fixed; bottom:20px; right:20px; z-index:99999; padding:12px 18px; border-radius:8px; color:white; font-weight:700; font-size:0.88rem; box-shadow:0 10px 25px rgba(0,0,0,0.22); font-family:sans-serif; max-width:90vw; box-sizing:border-box;';
            document.body.appendChild(el);
        }
        el.style.background = isError ? '#dc2626' : '#059669';
        el.innerText = message;
        el.style.display = 'block';
        clearTimeout(window._adminSaveToastTimer);
        window._adminSaveToastTimer = setTimeout(() => { el.style.display = 'none'; }, 2800);
    }

    async function runPartialSave(btnEl, updaterFn, label) {
        const origText = btnEl ? btnEl.innerText : '';
        const origBg = btnEl ? btnEl.style.background : '';
        if (btnEl) {
            btnEl.disabled = true;
            btnEl.innerText = 'Saving...';
            btnEl.style.opacity = '0.75';
        }
        try {
            const settings = getSettings();
            if (!settings.cryptoSettings || typeof settings.cryptoSettings !== 'object') {
                settings.cryptoSettings = typeof getDefaultCryptoSettings === 'function' ? getDefaultCryptoSettings() : {};
            }
            updaterFn(settings);
            await saveSettings(settings);
            if (btnEl) {
                btnEl.innerText = '✓ Saved';
                btnEl.style.background = '#16a34a';
                btnEl.style.opacity = '1';
                setTimeout(() => {
                    btnEl.innerText = origText;
                    btnEl.style.background = origBg;
                    btnEl.disabled = false;
                }, 1600);
            }
            showQuickAdminNotice(`✓ ${label} updated live!`);
        } catch (err) {
            console.error('[Admin Partial Save] Error:', err);
            if (btnEl) {
                btnEl.innerText = origText;
                btnEl.style.background = origBg;
                btnEl.style.opacity = '1';
                btnEl.disabled = false;
            }
            showQuickAdminNotice('Failed to save: ' + err.message, true);
        }
    }

    // Save ONLY UPI settings
    window.saveUpiSectionOnly = async function (btnEl) {
        const phonepeMerchantId = document.getElementById('setting-phonepe-merchantid').value.trim();
        const phonepeClientId = document.getElementById('setting-phonepe-clientid').value.trim();
        if (!phonepeMerchantId || !phonepeClientId) {
            alert('Please fill Merchant UPI ID and Account Holder Name.');
            return;
        }
        await runPartialSave(btnEl, (settings) => {
            settings.phonepeEnabled = document.getElementById('setting-phonepe-enabled').checked;
            settings.phonepeMerchantId = phonepeMerchantId;
            settings.phonepeClientId = phonepeClientId;
            settings.customQrUrl = document.getElementById('setting-custom-qr-url').value.trim();
            settings.phonepeClientSecret = document.getElementById('setting-phonepe-clientsecret').value.trim();
            settings.phonepeMode = document.getElementById('setting-phonepe-mode').value;
        }, 'UPI Settings');
    };

    // Save ONLY Crypto General settings (Enable, USD Rate, Notices)
    window.saveCryptoGeneralOnly = async function (btnEl) {
        const usdRate = parseFloat(document.getElementById('setting-crypto-usdrate').value);
        if (isNaN(usdRate) || usdRate <= 0) {
            alert('Please enter a valid USD / USDT rate greater than 0.');
            return;
        }
        await runPartialSave(btnEl, (settings) => {
            settings.cryptoSettings.enabled = document.getElementById('setting-crypto-enabled').checked;
            settings.cryptoSettings.usdRate = usdRate;
            settings.cryptoSettings.noticeText = document.getElementById('setting-crypto-notice').value.trim();
            settings.cryptoSettings.manualNoticeText = document.getElementById('setting-crypto-manual-notice').value.trim();
        }, 'Crypto General Settings');
    };

    // Save ONLY ONE Crypto Network card
    window.saveSingleCryptoNetwork = async function (btnEl) {
        const row = btnEl.closest('.crypto-net-row');
        if (!row) return;
        const id = row.dataset.id;
        const token = row.querySelector('.cn-token').value.trim() || 'USDT';
        const network = row.querySelector('.cn-network').value.trim() || 'TRC20';
        const address = row.querySelector('.cn-address').value.trim();
        if (!address) {
            alert(`Please enter Wallet Address for ${token} (${network}).`);
            return;
        }
        const updatedItem = {
            id,
            token,
            network,
            color: row.querySelector('.cn-color').value || '#10b981',
            address,
            payLink: row.querySelector('.cn-paylink').value.trim(),
            qrUrl: row.querySelector('.cn-qrurl').value.trim(),
            active: row.querySelector('.cn-active').checked
        };

        await runPartialSave(btnEl, (settings) => {
            const list = Array.isArray(settings.cryptoSettings.networks) ? [...settings.cryptoSettings.networks] : [];
            const idx = list.findIndex(n => n.id === id);
            if (idx !== -1) list[idx] = updatedItem;
            else list.push(updatedItem);
            settings.cryptoSettings.networks = list;
        }, `${token} (${network})`);
    };

    // Remove ONE Crypto Network card and persist immediately
    window.removeSingleCryptoNetwork = async function (btnEl) {
        const row = btnEl.closest('.crypto-net-row');
        if (!row) return;
        const token = row.querySelector('.cn-token').value.trim() || 'Network';
        const network = row.querySelector('.cn-network').value.trim() || '';
        if (!confirm(`Remove ${token} ${network} from Crypto options?`)) return;
        const id = row.dataset.id;
        row.remove();
        await runPartialSave(null, (settings) => {
            const list = Array.isArray(settings.cryptoSettings.networks) ? settings.cryptoSettings.networks : [];
            settings.cryptoSettings.networks = list.filter(n => n.id !== id);
        }, `${token} ${network} removed &`);
    };

    // Save ONLY ONE Other Method card
    window.saveSingleOtherMethod = async function (btnEl) {
        const row = btnEl.closest('.crypto-other-row');
        if (!row) return;
        const id = row.dataset.id;
        const name = row.querySelector('.om-name').value.trim() || 'Crypto';
        const account = row.querySelector('.om-account').value.trim();
        if (!account) {
            alert(`Please enter Account Number / Wallet for ${name}.`);
            return;
        }
        const updatedItem = {
            id,
            name,
            account,
            holder: row.querySelector('.om-holder').value.trim(),
            payLink: row.querySelector('.om-paylink').value.trim(),
            qrUrl: row.querySelector('.cn-qrurl').value.trim(),
            active: row.querySelector('.om-active').checked
        };

        await runPartialSave(btnEl, (settings) => {
            const list = Array.isArray(settings.cryptoSettings.otherMethods) ? [...settings.cryptoSettings.otherMethods] : [];
            const idx = list.findIndex(m => m.id === id);
            if (idx !== -1) list[idx] = updatedItem;
            else list.push(updatedItem);
            settings.cryptoSettings.otherMethods = list;
        }, name);
    };

    // Remove ONE Other Method card and persist immediately
    window.removeSingleOtherMethod = async function (btnEl) {
        const row = btnEl.closest('.crypto-other-row');
        if (!row) return;
        const name = row.querySelector('.om-name').value.trim() || 'Method';
        if (!confirm(`Remove "${name}" from Other Methods?`)) return;
        const id = row.dataset.id;
        row.remove();
        await runPartialSave(null, (settings) => {
            const list = Array.isArray(settings.cryptoSettings.otherMethods) ? settings.cryptoSettings.otherMethods : [];
            settings.cryptoSettings.otherMethods = list.filter(m => m.id !== id);
        }, `${name} removed &`);
    };

    // Save ONLY Promotions list
    window.savePromosSectionOnly = async function (btnEl) {
        const promotions = [];
        document.querySelectorAll('#crypto-promos-editor .crypto-promo-row').forEach(row => {
            const amount = row.querySelector('.cp-amount').value.trim();
            const bonus = row.querySelector('.cp-bonus').value.trim();
            if (amount && bonus) promotions.push({ amount, bonus });
        });
        await runPartialSave(btnEl, (settings) => {
            settings.cryptoSettings.promotions = promotions;
        }, 'Promotion Tiers');
    };

    // Save ONLY Firebase settings
    window.saveFirebaseSectionOnly = async function (btnEl) {
        const firebaseEnabled = document.getElementById('setting-firebase-enabled').checked;
        let firebaseConfig = document.getElementById('setting-firebase-config').value.trim();
        if (firebaseConfig) {
            try {
                firebaseConfig = JSON.parse(firebaseConfig);
            } catch (err) {
                try {
                    firebaseConfig = Function("return (" + firebaseConfig + ")")();
                } catch (err2) {
                    alert('Warning: Firebase configuration is not valid JSON. Storing as raw text.');
                }
            }
        }
        await runPartialSave(btnEl, (settings) => {
            settings.firebaseEnabled = firebaseEnabled;
            settings.firebaseConfig = firebaseConfig;
        }, 'Firebase Settings');
    };

    window.addCryptoNetworkRow = function (net = {}) {
        const container = document.getElementById('crypto-networks-editor');
        if (!container) return;
        const id = net.id || ('net_' + Date.now() + '_' + Math.floor(Math.random() * 1000));
        const row = document.createElement('div');
        row.className = 'crypto-editor-row crypto-net-row';
        row.dataset.id = id;
        row.style.cssText = 'border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px; margin-bottom: 12px; background: #f8fafc;';
        row.innerHTML = `
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px; margin-bottom: 10px;">
                <div>
                    <label style="display:block; font-size:0.75rem; font-weight:700; color:#334155; margin-bottom:4px;">Token (e.g. USDT)</label>
                    <input type="text" class="cn-token" value="${escapeAttr(net.token || 'USDT')}" placeholder="USDT" style="width:100%; padding:7px 9px; border:1px solid #cbd5e1; border-radius:4px; box-sizing:border-box;">
                </div>
                <div>
                    <label style="display:block; font-size:0.75rem; font-weight:700; color:#334155; margin-bottom:4px;">Network (e.g. TRC20)</label>
                    <input type="text" class="cn-network" value="${escapeAttr(net.network || 'TRC20')}" placeholder="TRC20" style="width:100%; padding:7px 9px; border:1px solid #cbd5e1; border-radius:4px; box-sizing:border-box;">
                </div>
                <div>
                    <label style="display:block; font-size:0.75rem; font-weight:700; color:#334155; margin-bottom:4px;">Badge Color</label>
                    <input type="color" class="cn-color" value="${escapeAttr(net.color || '#10b981')}" style="width:100%; height:34px; padding:2px; border:1px solid #cbd5e1; border-radius:4px; box-sizing:border-box; background:white;">
                </div>
                <div style="display:flex; align-items:flex-end; justify-content:space-between; gap:6px; flex-wrap:wrap;">
                    <label style="display:flex; align-items:center; gap:5px; font-size:0.82rem; font-weight:700; color:#0f766e; cursor:pointer; padding-bottom:6px;">
                        <input type="checkbox" class="cn-active" ${net.active !== false ? 'checked' : ''} style="width:16px; height:16px;"> Active
                    </label>
                    <div style="display:flex; gap:6px;">
                        <button type="button" onclick="saveSingleCryptoNetwork(this)" style="background:#0fa97b; color:white; border:none; border-radius:4px; padding:6px 12px; font-size:0.78rem; font-weight:700; cursor:pointer;">Save</button>
                        <button type="button" onclick="removeSingleCryptoNetwork(this)" style="background:#ef4444; color:white; border:none; border-radius:4px; padding:6px 10px; font-size:0.78rem; font-weight:700; cursor:pointer;">Remove</button>
                    </div>
                </div>
            </div>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; margin-bottom: 10px;">
                <div>
                    <label style="display:block; font-size:0.75rem; font-weight:700; color:#334155; margin-bottom:4px;">Wallet Address *</label>
                    <input type="text" class="cn-address" value="${escapeAttr(net.address)}" placeholder="Paste TRC20 / BEP20 wallet address..." style="width:100%; padding:7px 9px; border:1px solid #cbd5e1; border-radius:4px; font-family:monospace; font-size:0.85rem; box-sizing:border-box;">
                </div>
                <div>
                    <label style="display:block; font-size:0.75rem; font-weight:700; color:#334155; margin-bottom:4px;">Crypto Payment Link (Optional, supports {amount})</label>
                    <input type="text" class="cn-paylink" value="${escapeAttr(net.payLink)}" placeholder="e.g. https://link.trustwallet.com/... or Binance Pay link" style="width:100%; padding:7px 9px; border:1px solid #cbd5e1; border-radius:4px; font-size:0.85rem; box-sizing:border-box;">
                </div>
            </div>
            <div style="display: flex; align-items: center; gap: 12px; flex-wrap: wrap;">
                <div style="width: 48px; height: 48px; border: 1px solid #cbd5e1; border-radius: 6px; background: white; display: flex; align-items: center; justify-content: center; overflow: hidden; flex-shrink: 0;">
                    <img class="cn-qr-preview" src="${escapeAttr(net.qrUrl)}" style="width:100%; height:100%; object-fit:contain; ${net.qrUrl ? '' : 'display:none;'}">
                    <span class="cn-qr-placeholder" style="font-size:0.7rem; color:#94a3b8; ${net.qrUrl ? 'display:none;' : ''}">Auto QR</span>
                </div>
                <div style="flex: 1; min-width: 200px;">
                    <label style="display:block; font-size:0.75rem; font-weight:700; color:#334155; margin-bottom:4px;">Custom QR Image URL (or upload QR file below — leave blank for auto QR)</label>
                    <input type="text" class="cn-qrurl" value="${escapeAttr(net.qrUrl)}" oninput="window.syncQrPreviewFromUrl(this)" placeholder="Image URL or uploaded base64" style="width:100%; padding:6px 9px; border:1px solid #cbd5e1; border-radius:4px; font-size:0.82rem; box-sizing:border-box;">
                </div>
                <div>
                    <label style="display:block; font-size:0.75rem; font-weight:700; color:#334155; margin-bottom:4px;">Upload QR Image</label>
                    <input type="file" accept="image/*" onchange="window.handleAdminQrFile(this)" style="font-size:0.78rem; max-width:200px;">
                </div>
            </div>
        `;
        container.appendChild(row);
    };

    window.addOtherMethodRow = function (m = {}) {
        const container = document.getElementById('crypto-other-methods-editor');
        if (!container) return;
        const id = m.id || ('om_' + Date.now() + '_' + Math.floor(Math.random() * 1000));
        const row = document.createElement('div');
        row.className = 'crypto-editor-row crypto-other-row';
        row.dataset.id = id;
        row.style.cssText = 'border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px; margin-bottom: 12px; background: #f8fafc;';
        row.innerHTML = `
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(165px, 1fr)); gap: 10px; margin-bottom: 10px; align-items: end;">
                <div>
                    <label style="display:block; font-size:0.75rem; font-weight:700; color:#334155; margin-bottom:4px;">Method Name</label>
                    <input type="text" class="om-name" value="${escapeAttr(m.name)}" placeholder="e.g. RedotPay / BINANCE ID" style="width:100%; padding:7px 9px; border:1px solid #cbd5e1; border-radius:4px; box-sizing:border-box;">
                </div>
                <div>
                    <label style="display:block; font-size:0.75rem; font-weight:700; color:#334155; margin-bottom:4px;">Account Number / Wallet / ID</label>
                    <input type="text" class="om-account" value="${escapeAttr(m.account)}" placeholder="Wallet address, ID, or Email" style="width:100%; padding:7px 9px; border:1px solid #cbd5e1; border-radius:4px; font-family:monospace; font-size:0.84rem; box-sizing:border-box;">
                </div>
                <div>
                    <label style="display:block; font-size:0.75rem; font-weight:700; color:#334155; margin-bottom:4px;">Account Holder / Network Note</label>
                    <input type="text" class="om-holder" value="${escapeAttr(m.holder)}" placeholder="e.g. Tron (TRC20); Min 5USDT" style="width:100%; padding:7px 9px; border:1px solid #cbd5e1; border-radius:4px; box-sizing:border-box;">
                </div>
                <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; padding-bottom:4px; flex-wrap:wrap;">
                    <label style="display:flex; align-items:center; gap:5px; font-size:0.8rem; font-weight:700; color:#0f766e; cursor:pointer;">
                        <input type="checkbox" class="om-active" ${m.active !== false ? 'checked' : ''} style="width:16px; height:16px;"> Active
                    </label>
                    <div style="display:flex; gap:6px;">
                        <button type="button" onclick="saveSingleOtherMethod(this)" style="background:#0fa97b; color:white; border:none; border-radius:4px; padding:6px 12px; font-size:0.78rem; font-weight:700; cursor:pointer;">Save</button>
                        <button type="button" onclick="removeSingleOtherMethod(this)" style="background:#ef4444; color:white; border:none; border-radius:4px; padding:6px 10px; font-size:0.78rem; font-weight:700; cursor:pointer;">&times;</button>
                    </div>
                </div>
            </div>
            <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                <div style="width: 44px; height: 44px; border: 1px solid #cbd5e1; border-radius: 6px; background: white; display: flex; align-items: center; justify-content: center; overflow: hidden; flex-shrink: 0;">
                    <img class="cn-qr-preview" src="${escapeAttr(m.qrUrl)}" style="width:100%; height:100%; object-fit:contain; ${m.qrUrl ? '' : 'display:none;'}">
                    <span class="cn-qr-placeholder" style="font-size:0.65rem; color:#94a3b8; ${m.qrUrl ? 'display:none;' : ''}">Auto QR</span>
                </div>
                <div style="flex: 1; min-width: 180px;">
                    <label style="display:block; font-size:0.74rem; font-weight:700; color:#334155; margin-bottom:3px;">Direct Payment Link (Optional)</label>
                    <input type="text" class="om-paylink" value="${escapeAttr(m.payLink)}" placeholder="Optional crypto/payment link" style="width:100%; padding:6px 8px; border:1px solid #cbd5e1; border-radius:4px; font-size:0.82rem; box-sizing:border-box;">
                </div>
                <div style="flex: 1; min-width: 180px;">
                    <label style="display:block; font-size:0.74rem; font-weight:700; color:#334155; margin-bottom:3px;">QR Code URL (Optional)</label>
                    <input type="text" class="cn-qrurl" value="${escapeAttr(m.qrUrl)}" oninput="window.syncQrPreviewFromUrl(this)" placeholder="Leave empty for Auto QR" style="width:100%; padding:6px 8px; border:1px solid #cbd5e1; border-radius:4px; font-size:0.82rem; box-sizing:border-box;">
                </div>
                <div>
                    <label style="display:block; font-size:0.74rem; font-weight:700; color:#334155; margin-bottom:3px;">Upload QR</label>
                    <input type="file" accept="image/*" onchange="window.handleAdminQrFile(this)" style="font-size:0.76rem; max-width:185px;">
                </div>
            </div>
        `;
        container.appendChild(row);
    };

    window.addCryptoPromoRow = function (p = {}) {
        const container = document.getElementById('crypto-promos-editor');
        if (!container) return;
        const row = document.createElement('div');
        row.className = 'crypto-promo-row';
        row.style.cssText = 'display:flex; gap:10px; align-items:center; margin-bottom:8px;';
        row.innerHTML = `
            <input type="text" class="cp-amount" value="${escapeAttr(p.amount)}" placeholder="e.g. 500.00$" style="flex:1; padding:7px 9px; border:1px solid #cbd5e1; border-radius:4px;">
            <input type="text" class="cp-bonus" value="${escapeAttr(p.bonus)}" placeholder="e.g. +3%" style="width:120px; padding:7px 9px; border:1px solid #cbd5e1; border-radius:4px;">
            <button type="button" onclick="this.closest('.crypto-promo-row').remove()" style="background:#ef4444; color:white; border:none; border-radius:4px; padding:6px 10px; font-weight:700; cursor:pointer;">&times;</button>
        `;
        container.appendChild(row);
    };

    window.syncQrPreviewFromUrl = function (input) {
        const row = input.closest('.crypto-editor-row');
        if (!row) return;
        const img = row.querySelector('.cn-qr-preview');
        const ph = row.querySelector('.cn-qr-placeholder');
        const val = input.value.trim();
        if (val) {
            img.src = val;
            img.style.display = 'block';
            ph.style.display = 'none';
        } else {
            img.src = '';
            img.style.display = 'none';
            ph.style.display = 'block';
        }
    };

    window.handleAdminQrFile = function (fileInput) {
        const file = fileInput.files[0];
        if (!file) return;
        compressQrImage(file, (dataUrl) => {
            const row = fileInput.closest('.crypto-editor-row');
            if (!row) return;
            const urlInput = row.querySelector('.cn-qrurl');
            if (urlInput) {
                urlInput.value = dataUrl;
                window.syncQrPreviewFromUrl(urlInput);
            }
        });
    };

    window.renderAdminCryptoSettings = function (settings) {
        // Hydrate Meta Pixel & Conversions API inputs if present
        const metaCfg = (settings && settings.metaPixelSettings) ? settings.metaPixelSettings : (typeof getDefaultMetaPixelSettings === 'function' ? getDefaultMetaPixelSettings() : {});
        const metaEnabledEl = document.getElementById('setting-meta-enabled');
        if (metaEnabledEl) {
            metaEnabledEl.checked = metaCfg.enabled === true;
            const pidEl = document.getElementById('setting-meta-pixel-id');
            const tokEl = document.getElementById('setting-meta-capi-token');
            const testEl = document.getElementById('setting-meta-test-code');
            if (pidEl) pidEl.value = metaCfg.pixelId || '';
            if (tokEl) tokEl.value = metaCfg.capiAccessToken || '';
            if (testEl) testEl.value = metaCfg.testEventCode || '';
        }

        const cfg = (settings && settings.cryptoSettings) ? settings.cryptoSettings : (typeof getDefaultCryptoSettings === 'function' ? getDefaultCryptoSettings() : {});
        const enabledEl = document.getElementById('setting-crypto-enabled');
        if (!enabledEl) return;

        enabledEl.checked = cfg.enabled !== false;
        document.getElementById('setting-crypto-usdrate').value = cfg.usdRate || 1;
        document.getElementById('setting-crypto-notice').value = cfg.noticeText || '';
        document.getElementById('setting-crypto-manual-notice').value = cfg.manualNoticeText || '';

        const netContainer = document.getElementById('crypto-networks-editor');
        netContainer.innerHTML = '';
        (cfg.networks || []).forEach(n => window.addCryptoNetworkRow(n));

        const omContainer = document.getElementById('crypto-other-methods-editor');
        omContainer.innerHTML = '';
        (cfg.otherMethods || []).forEach(m => window.addOtherMethodRow(m));

        const promoContainer = document.getElementById('crypto-promos-editor');
        promoContainer.innerHTML = '';
        (cfg.promotions || []).forEach(p => window.addCryptoPromoRow(p));
    };

    window.collectAdminCryptoSettings = function () {
        const enabledEl = document.getElementById('setting-crypto-enabled');
        if (!enabledEl) return undefined;

        const networks = [];
        document.querySelectorAll('#crypto-networks-editor .crypto-net-row').forEach((row, idx) => {
            const token = row.querySelector('.cn-token').value.trim();
            const network = row.querySelector('.cn-network').value.trim();
            const address = row.querySelector('.cn-address').value.trim();
            if (!token && !address) return;
            networks.push({
                id: row.dataset.id || ('net_' + idx),
                token: token || 'USDT',
                network: network || 'TRC20',
                color: row.querySelector('.cn-color').value || '#10b981',
                address,
                payLink: row.querySelector('.cn-paylink').value.trim(),
                qrUrl: row.querySelector('.cn-qrurl').value.trim(),
                active: row.querySelector('.cn-active').checked
            });
        });

        const otherMethods = [];
        document.querySelectorAll('#crypto-other-methods-editor .crypto-other-row').forEach((row, idx) => {
            const name = row.querySelector('.om-name').value.trim();
            const account = row.querySelector('.om-account').value.trim();
            if (!name && !account) return;
            otherMethods.push({
                id: row.dataset.id || ('om_' + idx),
                name: name || 'Crypto',
                account,
                holder: row.querySelector('.om-holder').value.trim(),
                payLink: row.querySelector('.om-paylink').value.trim(),
                qrUrl: row.querySelector('.cn-qrurl').value.trim(),
                active: row.querySelector('.om-active').checked
            });
        });

        const promotions = [];
        document.querySelectorAll('#crypto-promos-editor .crypto-promo-row').forEach(row => {
            const amount = row.querySelector('.cp-amount').value.trim();
            const bonus = row.querySelector('.cp-bonus').value.trim();
            if (amount && bonus) promotions.push({ amount, bonus });
        });

        const usdRate = parseFloat(document.getElementById('setting-crypto-usdrate').value);

        return {
            enabled: enabledEl.checked,
            usdRate: (!isNaN(usdRate) && usdRate > 0) ? usdRate : 1,
            usdCurrencyMigrated: true,
            hiddenCryptoOptionsV1: true,
            hiddenCryptoOptionsV2: true,
            minDepositUsd: 5,
            noticeText: document.getElementById('setting-crypto-notice').value.trim(),
            manualNoticeText: document.getElementById('setting-crypto-manual-notice').value.trim(),
            networks,
            otherMethods,
            promotions
        };
    };

    // Individual save handler for Meta Pixel & Conversions API settings
    window.saveMetaPixelSettingsOnly = function (btnEl) {
        const enabledEl = document.getElementById('setting-meta-enabled');
        const pidEl = document.getElementById('setting-meta-pixel-id');
        const tokEl = document.getElementById('setting-meta-capi-token');
        const testEl = document.getElementById('setting-meta-test-code');
        if (!enabledEl || !pidEl) return;

        const pixelId = pidEl.value.trim();
        if (enabledEl.checked && !pixelId) {
            showQuickAdminNotice('Please enter your Meta Pixel ID before enabling.', true);
            return;
        }

        runPartialSave(btnEl, (settings) => {
            settings.metaPixelSettings = {
                enabled: enabledEl.checked,
                pixelId: pixelId,
                capiAccessToken: tokEl ? tokEl.value.trim() : '',
                testEventCode: testEl ? testEl.value.trim() : '',
                firePurchaseOnlyOnAdminApproval: true,
                metaPixelConfiguredV1: true
            };
        }, 'Meta Pixel & CAPI Settings');
    };

    // Real-time pending verification notification banner & sidebar badge
    let knownPendingIds = null;
    window.notifyAdminRealtimeOrders = function (orders) {
        const pendingOrders = (orders || []).filter(o => o.status === 'pending_verification');

        const menuOrdersBtn = document.querySelector('#menu-orders button');
        if (menuOrdersBtn) {
            let badge = document.getElementById('admin-pending-orders-badge');
            if (!badge) {
                badge = document.createElement('span');
                badge.id = 'admin-pending-orders-badge';
                badge.style.cssText = 'margin-left:auto; background:#ef4444; color:white; font-size:0.72rem; font-weight:800; padding:2px 7px; border-radius:999px; display:none;';
                menuOrdersBtn.appendChild(badge);
            }
            if (pendingOrders.length > 0) {
                badge.innerText = pendingOrders.length;
                badge.style.display = 'inline-block';
            } else {
                badge.style.display = 'none';
            }
        }

        const currentIds = new Set(pendingOrders.map(o => o.id));
        if (knownPendingIds !== null) {
            const newlyArrived = pendingOrders.filter(o => !knownPendingIds.has(o.id));
            if (newlyArrived.length > 0) {
                const latest = newlyArrived[0];
                const isCrypto = latest.paymentMethod === 'crypto';
                showAdminLiveToast(
                    `🔔 New ${isCrypto ? 'CRYPTO' : 'UPI'} Payment Confirmation!`,
                    `Order ${latest.id} — ${latest.customer ? latest.customer.name : 'Customer'} (${isCrypto && latest.cryptoAmountUsd ? '$' + Number(latest.cryptoAmountUsd).toFixed(2) + ' USD' : 'Verify Now'})`
                );
            }
        }
        knownPendingIds = currentIds;
    };

    function showAdminLiveToast(title, subtitle) {
        let toast = document.getElementById('admin-realtime-toast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'admin-realtime-toast';
            toast.style.cssText = 'position:fixed; top:14px; right:14px; left:auto; z-index:99999; background:#0f172a; color:white; border-left:4px solid #10b981; border-radius:8px; padding:14px 16px; box-shadow:0 12px 30px rgba(0,0,0,0.3); cursor:pointer; width:calc(100vw - 28px); max-width:360px; box-sizing:border-box; font-family:sans-serif;';
            toast.onclick = function () {
                toast.style.display = 'none';
                if (typeof switchTab === 'function') switchTab('orders');
            };
            document.body.appendChild(toast);
        }
        toast.innerHTML = `
            <div style="font-weight:800; font-size:0.92rem; color:#34d399; margin-bottom:4px;">${title}</div>
            <div style="font-size:0.84rem; color:#e2e8f0;">${subtitle}</div>
            <div style="font-size:0.74rem; color:#94a3b8; margin-top:6px;">Click to open Orders List & Approve →</div>
        `;
        toast.style.display = 'block';
        clearTimeout(window._adminLiveToastTimer);
        window._adminLiveToastTimer = setTimeout(() => { toast.style.display = 'none'; }, 10000);
    }
})();

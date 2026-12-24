const https = require('https');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Helper to hash PII using SHA-256 for Meta Conversions API compliance
function hashData(data) {
    if (!data) return null;
    const cleanData = String(data).trim().toLowerCase();
    if (!cleanData) return null;
    return crypto.createHash('sha256').update(cleanData).digest('hex');
}

function makeRequest(url, method, headers, postData = null) {
    return new Promise((resolve, reject) => {
        const urlObj = new URL(url);
        const options = {
            hostname: urlObj.hostname,
            path: urlObj.pathname + urlObj.search,
            method: method,
            headers: headers
        };

        const req = https.request(options, (res) => {
            let data = '';
            res.on('data', (chunk) => { data += chunk; });
            res.on('end', () => {
                resolve({ statusCode: res.statusCode, headers: res.headers, body: data });
            });
        });

        req.on('error', (e) => reject(e));
        if (postData) req.write(postData);
        req.end();
    });
}

function readServerMetaSettings() {
    try {
        const settingsPath = path.join(process.cwd(), 'settings.json');
        if (fs.existsSync(settingsPath)) {
            const raw = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
            return raw.metaPixelSettings || {};
        }
    } catch (e) {}
    return {};
}

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        res.statusCode = 200;
        res.end();
        return;
    }

    if (req.method !== 'POST') {
        res.statusCode = 405;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, message: 'Method Not Allowed' }));
        return;
    }

    async function processTracking(bodyData) {
        try {
            const order = bodyData.order;
            const reqMeta = bodyData.metaPixelSettings || {};
            const serverMeta = readServerMetaSettings();

            if (!order || !order.id) {
                res.statusCode = 400;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ success: false, message: 'Missing order object or order ID' }));
                return;
            }

            // STRICT GUARD: Only fire Purchase after Admin payment approval
            const approvedStatuses = ['pending', 'success', 'delivered', 'completed'];
            if (!approvedStatuses.includes(String(order.status || '').toLowerCase()) && !order.adminApproved) {
                res.statusCode = 403;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({
                    success: false,
                    skipped: true,
                    message: 'Purchase event blocked: order is not approved by Admin yet.'
                }));
                return;
            }

            const pixelId = String(reqMeta.pixelId || serverMeta.pixelId || process.env.META_PIXEL_ID || '').trim();
            const accessToken = String(reqMeta.capiAccessToken || serverMeta.capiAccessToken || process.env.META_CAPI_ACCESS_TOKEN || '').trim();
            const testEventCode = String(reqMeta.testEventCode || serverMeta.testEventCode || process.env.META_TEST_EVENT_CODE || '').trim();

            if (!pixelId || !accessToken) {
                res.statusCode = 200;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({
                    success: false,
                    skipped: true,
                    message: !pixelId
                        ? 'Meta Pixel ID not configured yet (add it in Admin -> Store Settings -> Meta Pixel).'
                        : 'CAPI Access Token not configured — browser Purchase pixel will fire automatically on customer device once approved.'
                }));
                return;
            }

            console.log(`[CAPI] Received admin-approved Purchase tracking for order: ${order.id} (Pixel: ${pixelId})`);

            // 1. Prepare Hashed User Data
            const userData = {};

            if (order.customer && order.customer.phone) {
                const cleanPhone = String(order.customer.phone).replace(/[^\d]/g, '');
                if (cleanPhone) userData.ph = [hashData(cleanPhone)];
            }

            if (order.customer && order.customer.email) {
                const hashedEmail = hashData(order.customer.email);
                if (hashedEmail) userData.em = [hashedEmail];
            }

            if (order.customer && order.customer.name) {
                const fullName = String(order.customer.name).trim();
                const parts = fullName.split(/\s+/);
                if (parts[0]) userData.fn = [hashData(parts[0])];
                if (parts.length > 1) userData.ln = [hashData(parts.slice(1).join(' '))];
            }

            if (order.customer) {
                if (order.customer.city) userData.ct = [hashData(order.customer.city)];
                if (order.customer.state) userData.st = [hashData(order.customer.state)];
                if (order.customer.pin) userData.zp = [hashData(order.customer.pin)];
            }

            // Include captured browser _fbp, _fbc, and User-Agent from checkout for high Event Match Quality
            if (order.metaTracking) {
                if (order.metaTracking.fbp) userData.fbp = String(order.metaTracking.fbp);
                if (order.metaTracking.fbc) userData.fbc = String(order.metaTracking.fbc);
                if (order.metaTracking.userAgent) userData.client_user_agent = String(order.metaTracking.userAgent);
            }

            // 2. Prepare Custom Data in USD (using actual paid/approved amount)
            let totalVal = 0;
            const rawVal = (order.paymentPlan === 'partial' && order.payableNow)
                ? order.payableNow
                : (order.cryptoAmountUsd || order.total || 0);
            const parsed = parseFloat(String(rawVal).replace(/[^\d.]/g, ''));
            if (!isNaN(parsed) && parsed > 0) totalVal = Number(parsed.toFixed(2));

            const contents = [];
            const contentIds = [];
            if (order.items && Array.isArray(order.items)) {
                order.items.forEach(item => {
                    const cid = String(item.id);
                    contentIds.push(cid);
                    contents.push({
                        id: cid,
                        quantity: Number(item.qty) || 1
                    });
                });
            }

            const customData = {
                value: totalVal,
                currency: 'USD',
                content_type: 'product',
                content_ids: contentIds,
                contents: contents,
                order_id: String(order.id)
            };

            const sourceUrl = (order.metaTracking && order.metaTracking.sourceUrl)
                ? String(order.metaTracking.sourceUrl)
                : `https://ikkodigital.shop/order-confirmation.html?orderId=${encodeURIComponent(order.id)}`;

            // 3. Prepare Meta CAPI Payload (event_id matches browser eventID for exact deduplication)
            const payload = {
                data: [
                    {
                        event_name: 'Purchase',
                        event_time: Math.floor(Date.now() / 1000),
                        event_id: `purchase_${order.id}`,
                        user_data: userData,
                        custom_data: customData,
                        event_source_url: sourceUrl,
                        action_source: 'website'
                    }
                ]
            };

            if (testEventCode) {
                payload.test_event_code = testEventCode;
            }

            const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(pixelId)}/events?access_token=${encodeURIComponent(accessToken)}`;
            console.log(`[CAPI] Dispatching approved Purchase for ${order.id}: $${totalVal} USD`);

            const response = await makeRequest(
                url,
                'POST',
                { 'Content-Type': 'application/json' },
                JSON.stringify(payload)
            );

            console.log(`[CAPI] Response ${response.statusCode}: ${response.body}`);

            if (response.statusCode >= 200 && response.statusCode < 300) {
                res.statusCode = 200;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ success: true, message: 'Purchase event tracked via Meta Conversions API', detail: response.body }));
            } else {
                res.statusCode = response.statusCode;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ success: false, message: 'Meta CAPI rejected event', detail: response.body }));
            }
        } catch (err) {
            console.error('[CAPI] Internal server error:', err);
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, message: 'Internal server error: ' + err.message }));
        }
    }

    if (req.body && typeof req.body === 'object') {
        await processTracking(req.body);
    } else {
        let body = '';
        req.on('data', chunk => { body += chunk.toString(); });
        req.on('end', async () => {
            try {
                const data = JSON.parse(body || '{}');
                await processTracking(data);
            } catch (e) {
                res.statusCode = 400;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ success: false, message: 'Invalid JSON body' }));
            }
        });
    }
};

// api/lookup.js - 地址查询

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    
    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    const { address } = req.query;

    if (!address || !address.match(/^0x[a-fA-F0-9]{40}$/)) {
        return res.status(400).json({ error: 'Invalid address' });
    }

    const addr = address.toLowerCase();
    
    try {
        // 获取持仓
        let positions = [];
        try {
            const posRes = await fetch(`https://data-api.polymarket.com/positions?user=${addr}`, {
                headers: { 'Accept': 'application/json', 'User-Agent': 'Mozilla/5.0' }
            });
            if (posRes.ok) {
                const data = await posRes.json();
                positions = Array.isArray(data) ? data : [];
            }
        } catch (e) {}

        // 获取活动
        let activity = [];
        try {
            const actRes = await fetch(`https://data-api.polymarket.com/activity?user=${addr}&limit=200`, {
                headers: { 'Accept': 'application/json', 'User-Agent': 'Mozilla/5.0' }
            });
            if (actRes.ok) {
                const data = await actRes.json();
                activity = Array.isArray(data) ? data : [];
            }
        } catch (e) {}

        // 获取 Polygon USDC 余额
        let balance = 0;
        try {
            const USDC = '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174';
            const balRes = await fetch(`https://api.polygonscan.com/api?module=account&action=tokenbalance&contractaddress=${USDC}&address=${addr}&tag=latest`);
            if (balRes.ok) {
                const data = await balRes.json();
                if (data.status === '1' && data.result) {
                    balance = parseInt(data.result) / 1e6;
                }
            }
        } catch (e) {}

        // 计算统计
        const portfolio = positions.reduce((s, p) => s + (parseFloat(p.currentValue) || 0), 0);
        const invested = positions.reduce((s, p) => s + (parseFloat(p.initialValue) || 0), 0);
        const unrealizedPnl = portfolio - invested;
        const totalVolume = activity.reduce((s, a) => s + Math.abs(parseFloat(a.value) || 0), 0);
        const buys = activity.filter(a => a.type === 'buy').length;
        const sells = activity.filter(a => a.type === 'sell').length;
        const winning = positions.filter(p => (parseFloat(p.currentValue) || 0) > (parseFloat(p.initialValue) || 0)).length;
        const losing = positions.filter(p => (parseFloat(p.currentValue) || 0) < (parseFloat(p.initialValue) || 0)).length;

        return res.status(200).json({
            success: true,
            address: addr,
            balance,
            portfolio,
            invested,
            unrealizedPnl,
            totalVolume,
            totalTrades: activity.length,
            buyCount: buys,
            sellCount: sells,
            positionCount: positions.length,
            winningCount: winning,
            losingCount: losing,
            winRate: positions.length > 0 ? (winning / positions.length * 100).toFixed(1) : 0,
            positions: positions,
            recentActivity: activity.slice(0, 50)
        });

    } catch (error) {
        return res.status(500).json({ success: false, error: error.message, address: addr });
    }
}

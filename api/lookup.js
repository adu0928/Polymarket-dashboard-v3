// Vercel Serverless Function - 地址查询
// 从 Polymarket API + Polygonscan 获取真实数据

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    const { address } = req.query;

    if (!address || !address.match(/^0x[a-fA-F0-9]{40}$/)) {
        return res.status(400).json({ error: 'Invalid address' });
    }

    const addr = address.toLowerCase();
    
    try {
        console.log('Looking up address:', addr);
        
        // 并行获取多个数据源
        const [positions, activity, polygonBalance] = await Promise.all([
            fetchPositions(addr),
            fetchActivity(addr),
            fetchPolygonBalance(addr)
        ]);

        // 计算统计数据
        const stats = calculateStats(positions, activity, polygonBalance);

        return res.status(200).json({
            success: true,
            address: addr,
            ...stats,
            positions: positions,
            recentActivity: activity.slice(0, 50)
        });

    } catch (error) {
        console.error('Lookup error:', error);
        return res.status(500).json({
            success: false,
            error: error.message,
            address: addr,
            // 返回空数据结构
            balance: 0,
            portfolio: 0,
            invested: 0,
            pnl: 0,
            positions: [],
            recentActivity: []
        });
    }
}

// 从 Polymarket Data API 获取持仓
async function fetchPositions(address) {
    try {
        const url = `https://data-api.polymarket.com/positions?user=${address}`;
        console.log('Fetching positions:', url);
        
        const response = await fetch(url, {
            headers: {
                'Accept': 'application/json',
                'User-Agent': 'Mozilla/5.0'
            }
        });
        
        if (!response.ok) {
            console.log('Positions API returned:', response.status);
            return [];
        }
        
        const data = await response.json();
        return Array.isArray(data) ? data : [];
    } catch (e) {
        console.error('Fetch positions error:', e.message);
        return [];
    }
}

// 从 Polymarket Data API 获取交易活动
async function fetchActivity(address) {
    try {
        const url = `https://data-api.polymarket.com/activity?user=${address}&limit=200`;
        console.log('Fetching activity:', url);
        
        const response = await fetch(url, {
            headers: {
                'Accept': 'application/json',
                'User-Agent': 'Mozilla/5.0'
            }
        });
        
        if (!response.ok) {
            console.log('Activity API returned:', response.status);
            return [];
        }
        
        const data = await response.json();
        return Array.isArray(data) ? data : [];
    } catch (e) {
        console.error('Fetch activity error:', e.message);
        return [];
    }
}

// 从 Polygonscan 获取 USDC 余额
async function fetchPolygonBalance(address) {
    try {
        // Polymarket 使用 Polygon 上的 USDC.e
        const USDC_CONTRACT = '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174';
        
        // 注意：需要 Polygonscan API Key 才能稳定使用
        // 免费API有速率限制
        const url = `https://api.polygonscan.com/api?module=account&action=tokenbalance&contractaddress=${USDC_CONTRACT}&address=${address}&tag=latest`;
        
        console.log('Fetching Polygon balance');
        
        const response = await fetch(url);
        
        if (!response.ok) {
            return 0;
        }
        
        const data = await response.json();
        
        if (data.status === '1' && data.result) {
            // USDC 有 6 位小数
            return parseInt(data.result) / 1e6;
        }
        
        return 0;
    } catch (e) {
        console.error('Fetch Polygon balance error:', e.message);
        return 0;
    }
}

// 计算统计数据
function calculateStats(positions, activity, polygonBalance) {
    // Portfolio 价值（当前持仓市值）
    const portfolio = positions.reduce((sum, p) => {
        return sum + (parseFloat(p.currentValue) || 0);
    }, 0);
    
    // 实际投入金额
    const invested = positions.reduce((sum, p) => {
        return sum + (parseFloat(p.initialValue) || 0);
    }, 0);
    
    // 未实现盈亏
    const unrealizedPnl = portfolio - invested;
    
    // 已实现盈亏（从交易活动计算）
    const realizedPnl = activity
        .filter(a => a.type === 'sell' || a.type === 'redeem')
        .reduce((sum, a) => sum + (parseFloat(a.profit) || 0), 0);
    
    // 总成交量
    const totalVolume = activity.reduce((sum, a) => {
        return sum + Math.abs(parseFloat(a.value) || 0);
    }, 0);
    
    // 交易统计
    const buys = activity.filter(a => a.type === 'buy').length;
    const sells = activity.filter(a => a.type === 'sell').length;
    
    // 参与的市场数
    const marketsSet = new Set();
    positions.forEach(p => {
        if (p.marketSlug) marketsSet.add(p.marketSlug);
    });
    activity.forEach(a => {
        if (a.marketSlug) marketsSet.add(a.marketSlug);
    });
    
    // 盈亏统计
    const winning = positions.filter(p => 
        (parseFloat(p.currentValue) || 0) > (parseFloat(p.initialValue) || 0)
    ).length;
    const losing = positions.filter(p => 
        (parseFloat(p.currentValue) || 0) < (parseFloat(p.initialValue) || 0)
    ).length;
    const neutral = positions.length - winning - losing;
    
    const winRate = positions.length > 0 
        ? (winning / positions.length * 100).toFixed(1) 
        : 0;

    // 活跃天数（估算）
    const dates = new Set();
    activity.forEach(a => {
        if (a.timestamp) {
            dates.add(new Date(a.timestamp).toDateString());
        }
    });

    return {
        // 余额相关
        balance: polygonBalance,
        portfolio: portfolio,
        invested: invested,
        unrealizedPnl: unrealizedPnl,
        realizedPnl: realizedPnl,
        totalPnl: unrealizedPnl + realizedPnl,
        
        // 交易相关
        totalVolume: totalVolume,
        totalTrades: activity.length,
        buyCount: buys,
        sellCount: sells,
        
        // 持仓相关
        positionCount: positions.length,
        marketCount: marketsSet.size,
        winningCount: winning,
        losingCount: losing,
        neutralCount: neutral,
        winRate: parseFloat(winRate),
        
        // 活跃度
        activeDays: dates.size,
        
        // LP奖励估算
        lpRewards: totalVolume * 0.001
    };
}

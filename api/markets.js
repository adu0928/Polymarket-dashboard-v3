// api/markets.js - 获取所有Polymarket市场

export default async function handler(req, res) {
    // CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    
    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    try {
        console.log('Fetching markets from Polymarket Gamma API...');
        
        let allMarkets = [];
        let offset = 0;
        const limit = 100;
        let hasMore = true;
        
        // 获取活跃市场
        while (hasMore && offset < 1000) {
            const url = `https://gamma-api.polymarket.com/markets?limit=${limit}&offset=${offset}&closed=false`;
            console.log('Fetching:', url);
            
            const response = await fetch(url, {
                headers: {
                    'Accept': 'application/json',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                }
            });
            
            if (!response.ok) {
                console.log('API returned:', response.status);
                break;
            }
            
            const data = await response.json();
            
            if (Array.isArray(data) && data.length > 0) {
                allMarkets.push(...data);
                offset += limit;
                hasMore = data.length === limit;
            } else {
                hasMore = false;
            }
        }
        
        // 获取一些已结算的热门市场
        const closedUrl = 'https://gamma-api.polymarket.com/markets?limit=100&offset=0&closed=true&order=volume&ascending=false';
        try {
            const closedRes = await fetch(closedUrl, {
                headers: { 'Accept': 'application/json', 'User-Agent': 'Mozilla/5.0' }
            });
            if (closedRes.ok) {
                const closedData = await closedRes.json();
                if (Array.isArray(closedData)) {
                    allMarkets.push(...closedData);
                }
            }
        } catch (e) {
            console.log('Failed to fetch closed markets');
        }

        console.log('Total markets:', allMarkets.length);

        // 处理数据
        const processed = allMarkets.map(m => {
            let priceYes = 50, priceNo = 50;
            try {
                if (m.outcomePrices) {
                    const prices = typeof m.outcomePrices === 'string' ? JSON.parse(m.outcomePrices) : m.outcomePrices;
                    priceYes = parseFloat(prices[0] || 0.5) * 100;
                    priceNo = parseFloat(prices[1] || 0.5) * 100;
                }
            } catch (e) {}
            
            const category = detectCategory(m);
            
            return {
                id: m.id || m.conditionId,
                slug: m.slug || '',
                title: m.question || m.title || 'Unknown',
                category: category,
                priceYes: Math.round(priceYes * 10) / 10,
                priceNo: Math.round(priceNo * 10) / 10,
                spread: Math.max(0, Math.round((priceYes + priceNo - 100) * 100) / 100),
                liquidity: parseFloat(m.liquidity) || 0,
                volume: parseFloat(m.volume) || 0,
                volume24h: parseFloat(m.volume24hr) || 0,
                endDate: m.endDate || null,
                active: !m.closed && m.active !== false
            };
        });

        // 按24h成交排序
        processed.sort((a, b) => b.volume24h - a.volume24h);

        res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');
        return res.status(200).json({
            success: true,
            count: processed.length,
            timestamp: new Date().toISOString(),
            markets: processed
        });

    } catch (error) {
        console.error('Error:', error);
        return res.status(500).json({
            success: false,
            error: error.message
        });
    }
}

function detectCategory(m) {
    const text = ((m.question || '') + ' ' + (m.title || '') + ' ' + (m.tags || []).join(' ')).toLowerCase();
    
    if (text.match(/trump|biden|election|president|congress|senate|politic|vote|democrat|republican/)) return 'Politics';
    if (text.match(/bitcoin|btc|ethereum|eth|crypto|solana|xrp|token|defi|nft|coinbase|binance/)) return 'Crypto';
    if (text.match(/super bowl|nba|nfl|ufc|premier league|champion|sport|playoff|finals|mvp/)) return 'Sports';
    if (text.match(/fed|stock|inflation|company|ceo|rate|market|economy|ipo|tesla|apple|amazon/)) return 'Business';
    if (text.match(/oscar|grammy|movie|film|taylor|entertainment|album|netflix|disney/)) return 'Entertainment';
    if (text.match(/ai|gpt|spacex|tech|science|nasa|space|robot/)) return 'Science';
    
    return 'Other';
}

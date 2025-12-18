// Vercel Serverless Function - 获取所有Polymarket市场
// 自动分页获取全部市场数据

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    const { type = 'all' } = req.query; // all, active, closed

    try {
        console.log('Fetching all markets from Polymarket API...');
        
        let allMarkets = [];
        
        // 1. 从 Gamma API 获取市场
        const gammaMarkets = await fetchAllFromGamma(type);
        allMarkets = gammaMarkets;
        
        console.log(`Total markets fetched: ${allMarkets.length}`);

        // 2. 处理和标准化数据
        const processed = allMarkets.map(m => processMarket(m));
        
        // 3. 按24h成交量排序
        processed.sort((a, b) => b.volume24h - a.volume24h);

        // 4. 返回结果
        res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');
        return res.status(200).json({
            success: true,
            count: processed.length,
            timestamp: new Date().toISOString(),
            markets: processed
        });

    } catch (error) {
        console.error('Error fetching markets:', error);
        return res.status(500).json({
            success: false,
            error: error.message
        });
    }
}

// 从 Gamma API 分页获取所有市场
async function fetchAllFromGamma(type) {
    const markets = [];
    const limit = 100;
    
    // 获取活跃市场
    if (type === 'all' || type === 'active') {
        let offset = 0;
        let hasMore = true;
        
        while (hasMore) {
            try {
                const url = `https://gamma-api.polymarket.com/markets?limit=${limit}&offset=${offset}&closed=false`;
                console.log(`Fetching active: ${url}`);
                
                const response = await fetch(url, {
                    headers: {
                        'Accept': 'application/json',
                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                    }
                });
                
                if (!response.ok) {
                    console.log(`Gamma API returned ${response.status}`);
                    break;
                }
                
                const data = await response.json();
                
                if (Array.isArray(data) && data.length > 0) {
                    markets.push(...data);
                    offset += limit;
                    hasMore = data.length === limit;
                    
                    // 防止请求过快
                    await sleep(100);
                } else {
                    hasMore = false;
                }
            } catch (e) {
                console.error('Error fetching active markets:', e.message);
                hasMore = false;
            }
        }
    }
    
    // 获取已结算市场
    if (type === 'all' || type === 'closed') {
        let offset = 0;
        let hasMore = true;
        let maxClosed = 300; // 限制已结算市场数量
        
        while (hasMore && offset < maxClosed) {
            try {
                const url = `https://gamma-api.polymarket.com/markets?limit=${limit}&offset=${offset}&closed=true&order=volume&ascending=false`;
                console.log(`Fetching closed: ${url}`);
                
                const response = await fetch(url, {
                    headers: {
                        'Accept': 'application/json',
                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                    }
                });
                
                if (!response.ok) break;
                
                const data = await response.json();
                
                if (Array.isArray(data) && data.length > 0) {
                    markets.push(...data);
                    offset += limit;
                    hasMore = data.length === limit;
                    await sleep(100);
                } else {
                    hasMore = false;
                }
            } catch (e) {
                console.error('Error fetching closed markets:', e.message);
                hasMore = false;
            }
        }
    }
    
    return markets;
}

// 处理单个市场数据
function processMarket(m) {
    // 解析价格
    let priceYes = 50, priceNo = 50;
    try {
        if (m.outcomePrices) {
            const prices = typeof m.outcomePrices === 'string' 
                ? JSON.parse(m.outcomePrices) 
                : m.outcomePrices;
            priceYes = parseFloat(prices[0] || 0.5) * 100;
            priceNo = parseFloat(prices[1] || 0.5) * 100;
        }
    } catch (e) {}
    
    // 检测类别
    const category = detectCategory(m);
    
    // 计算磨损
    const spread = Math.max(0, priceYes + priceNo - 100);
    
    return {
        id: m.id || m.conditionId,
        slug: m.slug || '',
        title: m.question || m.groupItemTitle || m.title || 'Unknown',
        description: m.description || '',
        category: category,
        priceYes: Math.round(priceYes * 10) / 10,
        priceNo: Math.round(priceNo * 10) / 10,
        spread: Math.round(spread * 100) / 100,
        liquidity: parseFloat(m.liquidity) || 0,
        volume: parseFloat(m.volume) || 0,
        volume24h: parseFloat(m.volume24hr) || parseFloat(m.volume24h) || 0,
        endDate: m.endDate || m.endDateIso || null,
        startDate: m.startDate || m.startDateIso || null,
        active: m.active !== false && !m.closed && m.closed !== true,
        closed: m.closed === true,
        resolved: m.resolved === true,
        image: m.image || null,
        tags: m.tags || []
    };
}

// 检测市场类别
function detectCategory(m) {
    const text = ((m.question || '') + ' ' + (m.groupItemTitle || '') + ' ' + (m.title || '')).toLowerCase();
    const tags = (m.tags || []).map(t => t.toLowerCase()).join(' ');
    const combined = text + ' ' + tags;
    
    // 政治
    if (combined.match(/president|election|trump|biden|congress|senate|governor|politic|vote|democrat|republican|white house|cabinet|impeach|pardon|inaugurat/)) {
        return 'Politics';
    }
    
    // 加密
    if (combined.match(/bitcoin|btc|ethereum|eth|crypto|solana|sol|xrp|doge|token|defi|nft|blockchain|coinbase|binance|sec.*crypto|etf.*bitcoin|bitcoin.*etf/)) {
        return 'Crypto';
    }
    
    // 体育
    if (combined.match(/super bowl|nba|nfl|ufc|premier league|champion|league|sport|playoff|finals|world series|wimbledon|open|cup|match|game.*vs|vs.*game|mvp|athlete|team/)) {
        return 'Sports';
    }
    
    // 商业
    if (combined.match(/fed|stock|inflation|gdp|company|ceo|rate|market|economy|business|ipo|earnings|revenue|profit|nasdaq|dow|s&p|tesla|apple|amazon|google|microsoft|nvidia/)) {
        return 'Business';
    }
    
    // 娱乐
    if (combined.match(/oscar|grammy|emmy|movie|film|taylor|game of|entertainment|album|song|artist|actor|actress|celebrity|netflix|disney|streaming|box office|award/)) {
        return 'Entertainment';
    }
    
    // 科技
    if (combined.match(/ai|gpt|openai|spacex|apple.*device|tech|science|nasa|space|rocket|launch|robot|machine learning|quantum|fusion/)) {
        return 'Science';
    }
    
    return 'Other';
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

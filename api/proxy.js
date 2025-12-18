// Vercel Serverless Function - 通用API代理

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    const { endpoint, ...params } = req.query;

    if (!endpoint) {
        return res.status(400).json({ error: 'Missing endpoint' });
    }

    // API端点映射
    const endpoints = {
        // Gamma API
        'gamma-markets': 'https://gamma-api.polymarket.com/markets',
        'gamma-events': 'https://gamma-api.polymarket.com/events',
        
        // CLOB API
        'clob-markets': 'https://clob.polymarket.com/markets',
        'clob-prices': 'https://clob.polymarket.com/prices',
        
        // Data API - 用户数据
        'positions': 'https://data-api.polymarket.com/positions',
        'activity': 'https://data-api.polymarket.com/activity',
        'trades': 'https://data-api.polymarket.com/trades',
        'earnings': 'https://data-api.polymarket.com/earnings',
        'balance': 'https://data-api.polymarket.com/balance',
        
        // Strapi API
        'strapi': 'https://strapi-matic.poly.market/markets'
    };

    const baseUrl = endpoints[endpoint];
    
    if (!baseUrl) {
        return res.status(400).json({ 
            error: 'Invalid endpoint',
            available: Object.keys(endpoints)
        });
    }

    // 构建URL
    const queryParams = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== '') {
            queryParams.append(key, value);
        }
    });

    const url = queryParams.toString() ? `${baseUrl}?${queryParams}` : baseUrl;

    try {
        console.log('Proxy fetching:', url);
        
        const response = await fetch(url, {
            method: 'GET',
            headers: {
                'Accept': 'application/json',
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Referer': 'https://polymarket.com/',
                'Origin': 'https://polymarket.com'
            }
        });

        if (!response.ok) {
            throw new Error(`API returned ${response.status}`);
        }

        const data = await response.json();
        
        res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=60');
        return res.status(200).json(data);

    } catch (error) {
        console.error('Proxy error:', error.message);
        return res.status(500).json({ 
            error: 'API fetch failed',
            message: error.message
        });
    }
}

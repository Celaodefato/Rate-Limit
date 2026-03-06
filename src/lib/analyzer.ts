import { chromium, Page, BrowserContext } from 'playwright';

export type SimulationProfile = 'common' | 'power' | 'bot';
export type DeviceType = 'desktop' | 'mobile';
export type NetworkSpeed = 'fiber' | '4g' | '3g';
export type LocationCode = 'BR' | 'US' | 'EU';

export interface PathResult {
    path: string;
    fullUrl: string;
    initialRequests: number;
    initialDataTransfer: number;
    userActionRequests: number;
    recommendedLimit: number;
    riskLevel: 'low' | 'medium' | 'high';
}

export interface AnalysisResult {
    url: string;
    profile: SimulationProfile;
    device: DeviceType;
    network: NetworkSpeed;
    location: LocationCode;
    initialRequests: number;
    initialDataTransfer: number;
    userActionRequests: number;
    userActionDataTransfer: number;
    recommendedLimit: number;
    timeline: { second: number; count: number }[];
    breakdown: {
        images: number;
        scripts: number;
        xhr: number;
        fetch: number;
        others: number;
    };
    pathResults?: PathResult[];
    scannedPaths?: number;
}

const DEVICES = {
    desktop: {
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        viewport: { width: 1920, height: 1080 }
    },
    mobile: {
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
        viewport: { width: 390, height: 844 },
        hasTouch: true
    }
};

const NETWORK_PROFILES = {
    fiber: { download: -1, upload: -1, latency: 2 },
    '4g': { download: 10 * 1024 * 1024 / 8, upload: 5 * 1024 * 1024 / 8, latency: 40 },
    '3g': { download: 1.5 * 1024 * 1024 / 8, upload: 750 * 1024 / 8, latency: 150 }
};

const LOCATIONS = {
    BR: { locale: 'pt-BR', timezone: 'America/Sao_Paulo', geolocation: { latitude: -23.5505, longitude: -46.6333 } },
    US: { locale: 'en-US', timezone: 'America/New_York', geolocation: { latitude: 40.7128, longitude: -74.0060 } },
    EU: { locale: 'en-GB', timezone: 'Europe/London', geolocation: { latitude: 51.5074, longitude: -0.1278 } }
};

async function discoverInternalLinks(page: Page, baseOrigin: string, maxLinks = 6): Promise<string[]> {
    try {
        const hrefs = await page.evaluate((origin) => {
            const anchors = Array.from(document.querySelectorAll('a[href]'));
            const seen = new Set<string>();
            const paths: string[] = [];
            for (const a of anchors) {
                const href = (a as HTMLAnchorElement).href;
                try {
                    const url = new URL(href);
                    if (url.origin === origin && url.pathname !== '/' && !url.pathname.includes('#') && !seen.has(url.pathname)) {
                        seen.add(url.pathname);
                        paths.push(url.pathname);
                    }
                } catch { }
            }
            return paths;
        }, baseOrigin);
        return hrefs.slice(0, maxLinks);
    } catch {
        return [];
    }
}

async function scanPath(
    context: BrowserContext,
    fullUrl: string,
    profile: SimulationProfile,
    network: NetworkSpeed,
    log: (msg: string) => void,
    onFrame?: (b64: string) => void
): Promise<PathResult> {
    const page = await context.newPage();

    if (network !== 'fiber') {
        const netProfile = NETWORK_PROFILES[network];
        const client = await page.context().newCDPSession(page);
        await client.send('Network.emulateNetworkConditions', {
            offline: false,
            downloadThroughput: netProfile.download,
            uploadThroughput: netProfile.upload,
            latency: netProfile.latency,
        });
    }

    let reqCount = 0;
    let dataTransfer = 0;
    let frameCount = 0;

    page.on('request', () => { reqCount++; });
    page.on('response', async (res) => {
        try {
            const size = (await res.headerValue('content-length')) || '0';
            dataTransfer += parseInt(size, 10);
        } catch { }
    });

    try {
        await page.goto(fullUrl, { waitUntil: 'load', timeout: 30000 });
        try { await page.waitForLoadState('networkidle', { timeout: 10000 }); } catch { }

        if (frameCount === 0 && onFrame) {
            const buf = await page.screenshot({ type: 'jpeg', quality: 60 });
            onFrame(buf.toString('base64'));
            frameCount++;
        }

        // Light interaction
        const scrollSteps = profile === 'power' ? 2 : (profile === 'bot' ? 0 : 1);
        for (let i = 0; i < scrollSteps; i++) {
            await page.evaluate(() => window.scrollBy(0, window.innerHeight / 2));
            await page.waitForTimeout(800);
            if (onFrame) {
                const buf = await page.screenshot({ type: 'jpeg', quality: 60 });
                onFrame(buf.toString('base64'));
            }
        }
    } catch (e) {
        log(`[WARN] Erro no path ${fullUrl}: ${e}`);
    }

    const urlPath = new URL(fullUrl).pathname;
    const initReqs = reqCount;
    const actionReqs = Math.max(reqCount - initReqs, 0);
    const actionsPerMin = profile === 'power' ? 25 : (profile === 'bot' ? 2 : 12);
    const buffer = profile === 'power' ? 2.2 : (network === '3g' ? 1.8 : 1.5);
    const rpm = Math.max(Math.ceil((initReqs + actionReqs * actionsPerMin) * buffer), 60);

    await page.close();

    return {
        path: urlPath,
        fullUrl,
        initialRequests: initReqs,
        initialDataTransfer: dataTransfer,
        userActionRequests: actionReqs,
        recommendedLimit: rpm,
        riskLevel: rpm > 250 ? 'high' : rpm > 120 ? 'medium' : 'low',
    };
}

export async function analyzeUrl(
    targetUrl: string,
    profile: SimulationProfile = 'common',
    device: DeviceType = 'desktop',
    network: NetworkSpeed = 'fiber',
    location: LocationCode = 'BR',
    onLog?: (message: string) => void,
    onFrame?: (base64: string) => void
): Promise<AnalysisResult> {
    const log = (msg: string) => onLog?.(msg);

    log(`[SYSTEM] Iniciando análise enterprise para: ${targetUrl}`);
    log(`[CONFIG] Perfil: ${profile} | Device: ${device} | Rede: ${network} | Local: ${location}`);

    const browser = await chromium.launch({ headless: true });
    const config = DEVICES[device];
    const locProfile = LOCATIONS[location];
    const netProfile = NETWORK_PROFILES[network];

    const context = await browser.newContext({
        userAgent: config.userAgent,
        viewport: config.viewport,
        hasTouch: device === 'mobile',
        locale: locProfile.locale,
        timezoneId: locProfile.timezone,
        geolocation: locProfile.geolocation,
        permissions: ['geolocation']
    });

    const page = await context.newPage();

    if (network !== 'fiber') {
        const client = await page.context().newCDPSession(page);
        await client.send('Network.emulateNetworkConditions', {
            offline: false,
            downloadThroughput: netProfile.download,
            uploadThroughput: netProfile.upload,
            latency: netProfile.latency,
        });
        log(`[NETWORK] Latência de ${netProfile.latency}ms aplicada (${network})`);
    }

    let initialSize = 0;
    const timeline: { second: number; count: number }[] = [];
    const startTime = Date.now();
    const breakdown = { images: 0, scripts: 0, xhr: 0, fetch: 0, others: 0 };

    const trackTimeline = () => {
        const sec = Math.floor((Date.now() - startTime) / 1000);
        const existing = timeline.find(t => t.second === sec);
        if (existing) existing.count++;
        else timeline.push({ second: sec, count: 1 });
    };

    page.on('request', (request) => {
        const type = request.resourceType();
        trackTimeline();
        if (type === 'image') breakdown.images++;
        else if (type === 'script') breakdown.scripts++;
        else if (type === 'xhr') breakdown.xhr++;
        else if (type === 'fetch') breakdown.fetch++;
        else breakdown.others++;
        if (type === 'xhr' || type === 'fetch') {
            log(`[API] Chamada assíncrona: ${request.url().substring(0, 60)}...`);
        }
    });

    page.on('response', async (response) => {
        try {
            const size = (await response.headerValue('content-length')) || '0';
            initialSize += parseInt(size, 10);
        } catch { }
    });

    // === PHASE 1: Root Page ===
    log(`[BROWSER] Carregando página raiz (/)...`);
    await page.goto(targetUrl, { waitUntil: 'load', timeout: 60000 });

    try {
        const buf = await page.screenshot({ type: 'jpeg', quality: 60 });
        onFrame?.(buf.toString('base64'));
    } catch { }

    try {
        await page.waitForLoadState('networkidle', { timeout: 15000 });
    } catch {
        log(`[WARN] Timeout de network idle. Continuando...`);
    }

    const initialCount = await getRequestCount(page);
    log(`[STATS] Raiz: ${initialCount} requisições | ${Math.round(initialSize / 1024)}KB`);

    // === PHASE 2: Discover Internal Links ===
    const baseOrigin = new URL(targetUrl).origin;
    const maxPaths = profile === 'power' ? 5 : (profile === 'bot' ? 2 : 3);
    log(`[CRAWLER] Descobrindo links internos (máx: ${maxPaths})...`);
    const internalPaths = await discoverInternalLinks(page, baseOrigin, maxPaths);
    log(`[CRAWLER] ${internalPaths.length} paths encontrados: ${internalPaths.join(', ') || 'nenhum'}`);

    // === PHASE 3: Simulate Root Interaction ===
    log(`[SIMULATOR] Interação humana na raiz (${profile})...`);
    let beforeActionCount = initialCount;

    const scrollIntensity = profile === 'power' ? 3 : (profile === 'bot' ? 0 : 1);
    const hoverIntensity = profile === 'power' ? 5 : (profile === 'bot' ? 1 : 2);

    for (let i = 0; i < scrollIntensity; i++) {
        log(`[ACTION] Scroll ${i + 1}/${scrollIntensity} na raiz...`);
        await page.evaluate(() => window.scrollBy(0, window.innerHeight / 2));
        try {
            const buf = await page.screenshot({ type: 'jpeg', quality: 60 });
            onFrame?.(buf.toString('base64'));
        } catch { }
        await page.waitForTimeout(1000);
    }

    const links = await page.$$('a');
    let hoverCount = 0;
    for (const link of links) {
        if (hoverCount >= hoverIntensity) break;
        try {
            if (await link.isVisible()) {
                log(`[ACTION] Hover em link ${hoverCount + 1}...`);
                await link.hover({ timeout: 1500 });
                await page.waitForTimeout(500);
                hoverCount++;
            }
        } catch { }
    }

    const rootActionCount = (await getRequestCount(page)) - beforeActionCount;
    log(`[STATS] Interações na raiz geraram ${rootActionCount} requisições extras.`);
    await page.close();

    // === PHASE 4: Scan discovered paths ===
    const pathResults: PathResult[] = [];

    if (internalPaths.length > 0) {
        log(`[CRAWLER] Iniciando scan por path...`);
        for (const path of internalPaths) {
            const fullUrl = `${baseOrigin}${path}`;
            log(`[PATH] Auditando: ${path}`);
            try {
                const pathResult = await scanPath(context, fullUrl, profile, network, log, onFrame);
                pathResults.push(pathResult);
                log(`[PATH] ${path} → ${pathResult.recommendedLimit} RPM (${pathResult.riskLevel.toUpperCase()} RISK)`);
            } catch (e) {
                log(`[WARN] Falha no path ${path}: ${e}`);
            }
        }
    }

    await browser.close();
    log(`[SYSTEM] Browser encerrado. Calculando recomendação global...`);

    const actionsPerMin = profile === 'power' ? 25 : (profile === 'bot' ? 2 : 12);
    const safetyBuffer = profile === 'power' ? 2.2 : (network === '3g' ? 1.8 : 1.5);
    const rootRpm = Math.ceil((initialCount + rootActionCount * actionsPerMin) * safetyBuffer);

    // Global recommended = worst case across all scanned paths
    const allRpms = [rootRpm, ...pathResults.map(p => p.recommendedLimit)];
    const globalRpm = Math.max(...allRpms, 60);

    log(`[DONE] Global: ${globalRpm} RPM | Paths: ${pathResults.length} auditados.`);

    return {
        url: targetUrl,
        profile,
        device,
        network,
        location,
        initialRequests: initialCount,
        initialDataTransfer: initialSize,
        userActionRequests: rootActionCount,
        userActionDataTransfer: 0,
        recommendedLimit: globalRpm,
        timeline,
        breakdown,
        pathResults,
        scannedPaths: pathResults.length + 1,
    };
}

async function getRequestCount(page: Page): Promise<number> {
    return await page.evaluate(() => window.performance.getEntriesByType('resource').length);
}

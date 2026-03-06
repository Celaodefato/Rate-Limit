import { chromium, Page, Request, Response } from 'playwright';

export type SimulationProfile = 'common' | 'power' | 'bot';
export type DeviceType = 'desktop' | 'mobile';
export type NetworkSpeed = 'fiber' | '4g' | '3g';
export type LocationCode = 'BR' | 'US' | 'EU';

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
    const frame = async () => {
        try {
            const buffer = await page.screenshot({ type: 'jpeg', quality: 60 });
            onFrame?.(buffer.toString('base64'));
        } catch (e) { }
    };


    log(`[SYSTEM] Iniciando análise enterprise para: ${targetUrl}`);
    log(`[CONFIG] Perfil: ${profile} | Device: ${device} | Rede: ${network} | Local: ${location}`);

    const browser = await chromium.launch({ headless: true });
    const config = DEVICES[device];
    const netProfile = NETWORK_PROFILES[network];
    const locProfile = LOCATIONS[location];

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

    // Set network throttling
    if (network !== 'fiber') {
        const client = await page.context().newCDPSession(page);
        await client.send('Network.emulateNetworkConditions', {
            offline: false,
            downloadThroughput: netProfile.download,
            uploadThroughput: netProfile.upload,
            latency: netProfile.latency,
        });
        log(`[NETWORK] Latência de ${netProfile.latency}ms aplicada (Perfil ${network})`);
    }

    let initialCount = 0;
    let initialSize = 0;
    let actionCount = 0;
    let actionSize = 0;

    const timeline: { second: number; count: number }[] = [];
    const startTime = Date.now();

    const breakdown = {
        images: 0,
        scripts: 0,
        xhr: 0,
        fetch: 0,
        others: 0,
    };

    const trackTimeline = () => {
        const sec = Math.floor((Date.now() - startTime) / 1000);
        const existing = timeline.find(t => t.second === sec);
        if (existing) existing.count++;
        else timeline.push({ second: sec, count: 1 });
    };

    page.on('request', (request: Request) => {
        const type = request.resourceType();
        trackTimeline();
        if (type === 'image') breakdown.images++;
        else if (type === 'script') breakdown.scripts++;
        else if (type === 'xhr') breakdown.xhr++;
        else if (type === 'fetch') breakdown.fetch++;
        else breakdown.others++;

        if (type === 'xhr' || type === 'fetch') {
            log(`[API] Detectada chamada assíncrona: ${request.url().substring(0, 50)}...`);
        }
    });

    page.on('response', async (response: Response) => {
        try {
            const size = (await response.headerValue('content-length')) || '0';
            initialSize += parseInt(size, 10);
        } catch (e) { }
    });

    log(`[BROWSER] Carregando página inicial...`);
    await page.goto(targetUrl, { waitUntil: 'load', timeout: 60000 });
    await frame();


    log(`[BROWSER] Aguardando estabilização da rede (Network Idle)...`);
    try {
        await page.waitForLoadState('networkidle', { timeout: 15000 });
    } catch (e) {
        log(`[WARN] Tempo limite de estabilização atingido. Continuando...`);
    }

    initialCount = await getRequestCount(page);
    log(`[STATS] Carga inicial: ${initialCount} requisições e ${Math.round(initialSize / 1024)}KB transferidos.`);
    await frame();


    // Simulation Phase
    log(`[SIMULATOR] Iniciando fase de interação humana (${profile})...`);
    const beforeActionCount = initialCount;
    const beforeActionSize = initialSize;

    try {
        const scrollIntensity = profile === 'power' ? 3 : (profile === 'bot' ? 0 : 1);
        const hoverIntensity = profile === 'power' ? 5 : (profile === 'bot' ? 1 : 2);

        for (let i = 0; i < scrollIntensity; i++) {
            log(`[ACTION] Executando Scroll ${i + 1}/${scrollIntensity}...`);
            await page.evaluate(() => window.scrollBy(0, window.innerHeight / 2));
            await frame();
            await page.waitForTimeout(1000); // Wait for potential lazy loading
        }


        const links = await page.$$('a');
        let hoverCount = 0;
        for (const link of links) {
            if (hoverCount >= hoverIntensity) break;
            try {
                if (await link.isVisible()) {
                    log(`[ACTION] Simulando Hover em elemento ${hoverCount + 1}...`);
                    await link.hover({ timeout: 1500 });
                    await frame();
                    await page.waitForTimeout(500);
                    hoverCount++;
                }

            } catch (e) { }
        }
    } catch (e) {
        log(`[ERROR] Erro na fase de simulação: ${e}`);
    }

    actionCount = (await getRequestCount(page)) - beforeActionCount;
    actionSize = initialSize - beforeActionSize;
    log(`[STATS] Interações geraram ${actionCount} requisições extras.`);

    await browser.close();
    log(`[SYSTEM] Browser encerrado. Calculando recomendação final...`);

    const actionsPerMin = profile === 'power' ? 25 : (profile === 'bot' ? 2 : 12);
    const safetyBuffer = profile === 'power' ? 2.2 : (network === '3g' ? 1.8 : 1.5);

    // Final RPM calculation
    const recommendedLimit = Math.ceil((initialCount + actionCount * actionsPerMin) * safetyBuffer);

    log(`[DONE] Análise concluída. Limite recomendado: ${recommendedLimit} RPM.`);

    return {
        url: targetUrl,
        profile,
        device,
        network,
        location,
        initialRequests: initialCount,
        initialDataTransfer: initialSize,
        userActionRequests: actionCount,
        userActionDataTransfer: actionSize,
        recommendedLimit: Math.max(recommendedLimit, 60),
        timeline,
        breakdown,
    };
}

async function getRequestCount(page: Page): Promise<number> {
    return await page.evaluate(() => window.performance.getEntriesByType('resource').length);
}

import { NextRequest, NextResponse } from 'next/server';
import { analyzeUrl } from '@/lib/analyzer';

export async function POST(req: NextRequest) {
    const { url, profile, device, network, location } = await req.json();

    if (!url || !url.startsWith('http')) {
        return NextResponse.json({ error: 'Invalid URL provided' }, { status: 400 });
    }

    const encoder = new TextEncoder();

    const stream = new ReadableStream({
        async start(controller) {
            const send = (data: any) => {
                controller.enqueue(encoder.encode(JSON.stringify(data) + '\n'));
            };

            try {
                const results = await analyzeUrl(url, profile, device, network, location, (msg) => {
                    send({ type: 'log', message: msg });
                }, (base64) => {
                    send({ type: 'frame', data: base64 });
                });

                send({ type: 'result', data: results });
                controller.close();
            } catch (error: any) {
                send({ type: 'error', message: error.message });
                controller.close();
            }
        },
    });

    return new Response(stream, {
        headers: {
            'Content-Type': 'application/x-ndjson',
            'Cache-Control': 'no-cache',
            'Connection': 'keep-alive',
        },
    });
}

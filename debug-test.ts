import { analyzeUrl } from './src/lib/analyzer';

async function test() {
    const url = 'https://www.exa.com.br/';
    console.log(`Testing analysis for: ${url}`);
    try {
        const result = await analyzeUrl(url);
        console.log('Success:', result);
    } catch (error) {
        console.error('Failed:', error);
    }
}

test();

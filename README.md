# Rate Limit Auditor Elite

Uma ferramenta profissional de auditoria de rate limit para aplicações web. Simula tráfego real usando Playwright para calcular o limite de requisições ideal para seu WAF.

## Como rodar

```bash
git clone https://github.com/Celaodefato/Rate-Limit.git
cd Rate-Limit
npm install && npx playwright install chromium && npm run dev
```

Acesse em: **http://localhost:3000**

> ⚠️ O `npx playwright install chromium` é obrigatório — ele instala o browser que realiza a simulação de tráfego. Sem ele, a análise retorna erro 500.

## Funcionalidades

- 🔍 **Análise Real de Tráfego** — Simula carregamento de página e interações humanas (scroll, hover)
- 🎥 **Live Feed** — Veja o browser em tempo real enquanto a auditoria acontece
- 🌎 **Multi-Perfil** — Suporte a perfis (Comum, Power, Bot), dispositivos (Desktop, Mobile), redes (Fiber, 4G, 3G) e regiões (BR, US, EU)
- 📋 **Deploy Guide** — Passo a passo para configurar o rate limit no **Cloudflare**, **AWS WAF** e **Nginx**
- 💾 **Audit Registry** — Histórico de todas as auditorias salvas localmente
- 📄 **Exportação** — Gera snippets prontos para colar no seu WAF

## Stack

- **Next.js 15** + **TypeScript**
- **Playwright** (automação de browser)
- **Framer Motion** (animações)
- **Tailwind CSS**

## Algoritmo

```
RPM = (L + (Δ × F)) × B
```

| Variável | Descrição |
|---|---|
| `L` | Carga estática (requisições do load inicial) |
| `Δ` | Delta de ação (requisições por interação) |
| `F` | Fator humano (ações por minuto) |
| `B` | Buffer de segurança (1.5x padrão, 2.2x Power) |

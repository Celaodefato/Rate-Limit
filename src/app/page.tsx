"use client";

import { useState, useEffect, useRef } from 'react';
import {
  Shield, Zap, MousePointer2, BarChart3, Loader2, Link as LinkIcon,
  AlertCircle, Save, Trash2, Copy, FileCode, CheckCircle2, HelpCircle,
  Network, Cpu, Smartphone, Monitor, Activity, Globe, Server,
  Wifi, MapPin, Download, Terminal as TerminalIcon, ChevronRight, Layers, Fingerprint
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

type SimulationProfile = 'common' | 'power' | 'bot';
type DeviceType = 'desktop' | 'mobile';
type NetworkSpeed = 'fiber' | '4g' | '3g';
type LocationCode = 'BR' | 'US' | 'EU';

interface PathResult {
  path: string;
  fullUrl: string;
  initialRequests: number;
  initialDataTransfer: number;
  userActionRequests: number;
  recommendedLimit: number;
  riskLevel: 'low' | 'medium' | 'high';
  isLoginPage?: boolean;
  loginRpmSuggestion?: number;
}

interface AuditEvidence {
  rootUrl: string;
  rootInitialRequests: number;
  rootActionRequests: number;
  actionsPerMin: number;
  safetyBuffer: number;
  formula: string;
  rootRpm: number;
  globalRpm: number;
  worstPath: string;
  loginPagesFound: string[];
  scanDurationMs: number;
  totalRequestsObserved: number;
}

interface AnalysisResult {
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
  timestamp: number;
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
  auditEvidence?: AuditEvidence;
}


export default function RateLimitDashboard() {
  const [url, setUrl] = useState('');
  const [profile, setProfile] = useState<SimulationProfile>('common');
  const [device, setDevice] = useState<DeviceType>('desktop');
  const [network, setNetwork] = useState<NetworkSpeed>('fiber');
  const [location, setLocation] = useState<LocationCode>('BR');

  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [error, setError] = useState('');
  const [savedConfigs, setSavedConfigs] = useState<AnalysisResult[]>([]);
  const [copiedIndex, setCopiedIndex] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'analyze' | 'how-it-works'>('analyze');
  const [showGuide, setShowGuide] = useState(false);
  const [guideConfig, setGuideConfig] = useState<AnalysisResult | null>(null);


  const [logs, setLogs] = useState<string[]>([]);
  const [currentFrame, setCurrentFrame] = useState<string | null>(null);
  const terminalEndRef = useRef<HTMLDivElement>(null);


  useEffect(() => {
    terminalEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs]);

  useEffect(() => {
    const saved = localStorage.getItem('rate_limit_configs');
    if (saved) {
      try {
        setSavedConfigs(JSON.parse(saved));
      } catch (e) {
        console.error("Failed to parse saved configs");
      }
    }
  }, []);

  useEffect(() => {
    localStorage.setItem('rate_limit_configs', JSON.stringify(savedConfigs));
  }, [savedConfigs]);

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url) return;

    setLoading(true);
    setError('');
    setResult(null);
    setLogs([]);
    setCurrentFrame(null);
    setActiveTab('analyze');


    try {
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, profile, device, network, location }),
      });

      if (!res.body) throw new Error('No readable stream from server.');

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.trim()) continue;
          const data = JSON.parse(line);

          if (data.type === 'log') {
            setLogs(prev => [...prev, data.message]);
          } else if (data.type === 'frame') {
            setCurrentFrame(data.data);
          } else if (data.type === 'result') {
            setResult({ ...data.data, timestamp: Date.now() });
          } else if (data.type === 'error') {

            throw new Error(data.message);
          }
        }
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const saveConfig = () => {
    if (!result) return;
    const exists = savedConfigs.find(c => c.url === result.url && c.profile === result.profile && c.device === result.device && c.network === result.network && c.location === result.location);
    if (exists) {
      setSavedConfigs(prev => prev.map(c =>
        (c.url === result.url && c.profile === result.profile && c.device === result.device && c.network === result.network && c.location === result.location)
          ? result : c));
    } else {
      setSavedConfigs(prev => [result, ...prev]);
    }
  };

  const deleteConfig = (config: AnalysisResult) => {
    setSavedConfigs(prev => prev.filter(c =>
      !(c.url === config.url && c.profile === config.profile && c.device === config.device && c.network === config.network && c.location === config.location)
    ));
  };

  const openGuide = (config: AnalysisResult) => {
    setGuideConfig(config);
    setShowGuide(true);
  };


  const getSnippet = (config: AnalysisResult, type: 'nginx' | 'cloudflare' | 'aws' | 'report') => {
    const hostname = new URL(config.url).hostname;
    const rpm = config.recommendedLimit;

    switch (type) {
      case 'nginx':
        return `limit_req_zone $binary_remote_addr zone=limit_${hostname.replace(/\./g, '_')}:10m rate=${rpm}r/m;`;
      case 'cloudflare':
        return `Expression: (http.host eq "${hostname}")\nAction: Rate Limit\nRate: ${rpm} requests per 1 minute`;
      case 'aws':
        return `{"Name": "RateLimit-${hostname}", "Priority": 1, "Action": {"Block": {}}, "VisibilityConfig": {"SampledRequestsEnabled": true}, "Statement": {"RateBasedStatement": {"Limit": ${rpm}, "AggregateKeyType": "IP"}}}`;
      case 'report':
        return `ANTIGRAVITY AUDIT STATUS: SUCCESS\nTARGET: ${config.url}\nRECOMMENDED_RPM: ${rpm}`;
      default:
        return '';
    }
  };

  const copySnippet = (config: AnalysisResult, type: 'nginx' | 'cloudflare' | 'aws' | 'report', idx: string) => {
    const snippet = getSnippet(config, type);
    navigator.clipboard.writeText(snippet);
    setCopiedIndex(`${idx}-${type}`);
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  return (
    <div className="min-h-screen bg-[#020202] text-[#e0e0e0] font-[family-name:var(--font-geist-sans)] selection:bg-cyan-500/30 overflow-x-hidden">
      {/* Ambient Background */}
      <div className="fixed inset-0 pointer-events-none">
        <div className="absolute top-0 left-1/4 w-[500px] h-[500px] bg-cyan-500/5 blur-[120px] rounded-full"></div>
        <div className="absolute bottom-0 right-1/4 w-[600px] h-[600px] bg-blue-600/5 blur-[150px] rounded-full"></div>
        <div className="absolute inset-0 bg-[url('https://grainy-gradients.vercel.app/noise.svg')] opacity-20 contrast-150 brightness-100"></div>
      </div>

      {/* Sidebar / Navigation (Premium Desktop) */}
      <div className="flex min-h-screen">
        <nav className="w-20 lg:w-24 border-r border-white/5 bg-[#050505] flex flex-col items-center py-10 gap-8 z-50 print:hidden hidden md:flex">
          <div className="p-3 bg-cyan-500/10 rounded-2xl border border-cyan-500/20 mb-8">
            <Shield className="text-cyan-500" size={24} />
          </div>
          <NavIcon active={activeTab === 'analyze'} onClick={() => setActiveTab('analyze')} icon={Activity} />
          <NavIcon active={activeTab === 'how-it-works'} onClick={() => setActiveTab('how-it-works')} icon={HelpCircle} />
          <div className="mt-auto p-4 opacity-20">
            <Fingerprint size={20} />
          </div>
        </nav>

        {/* Main Content */}
        <main className="flex-1 p-6 md:p-12 lg:p-16 relative z-10">
          <header className="max-w-7xl mx-auto mb-16 flex flex-col md:flex-row md:items-end justify-between gap-8 pb-12 border-b border-white/5">
            <div className="space-y-4">
              <motion.div
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                className="flex items-center gap-2 text-[10px] font-black tracking-[0.4em] text-cyan-500 uppercase"
              >
                <span className="w-8 h-px bg-cyan-500/30"></span>
                Security Auditor Professional v4.0
              </motion.div>
              <motion.h1
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.1 }}
                className="text-5xl md:text-7xl font-black tracking-tighter leading-none"
              >
                AUDIT <span className="text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-blue-600">CENTER</span>
              </motion.h1>
            </div>
            <div className="flex gap-4 print:hidden md:hidden">
              <TabMobile active={activeTab === 'analyze'} onClick={() => setActiveTab('analyze')} label="Audit" />
              <TabMobile active={activeTab === 'how-it-works'} onClick={() => setActiveTab('how-it-works')} label="Guide" />
            </div>
          </header>

          <div className="max-w-7xl mx-auto space-y-12">
            {activeTab === 'analyze' ? (
              <AnimatePresence mode="wait">
                <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="space-y-12">
                  {/* Control Matrix */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 print:hidden">
                    <div className="lg:col-span-8 space-y-6">
                      <div className="relative group">
                        <div className="absolute -inset-[1px] bg-gradient-to-r from-cyan-500/20 to-blue-600/20 rounded-2xl blur-sm opacity-0 group-focus-within:opacity-100 transition-opacity"></div>
                        <div className="relative bg-[#0a0a0a] border border-white/5 rounded-2xl overflow-hidden flex flex-col md:flex-row shadow-2xl">
                          <div className="flex-1 flex items-center px-6 border-r border-white/5 bg-white/[0.01]">
                            <Globe className="text-gray-600 group-focus-within:text-cyan-500 transition-colors" size={20} />
                            <input
                              type="url"
                              placeholder="HTTPS://ENTER_TARGET_DOMAIN.COM"
                              value={url}
                              onChange={(e) => setUrl(e.target.value)}
                              className="w-full bg-transparent py-8 px-6 focus:outline-none text-xl font-black tracking-tight placeholder:text-zinc-800"
                              required
                            />
                          </div>
                          <button
                            onClick={handleAnalyze}
                            disabled={loading}
                            className="bg-cyan-600 hover:bg-cyan-500 disabled:bg-zinc-900 text-black font-black px-12 py-8 flex items-center justify-center gap-3 transition-all active:scale-[0.98]"
                          >
                            {loading ? <Loader2 className="animate-spin" size={24} /> : <Zap size={24} />}
                            <span className="hidden md:inline">RUN_AUDIT</span>
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                        <ControlGroup label="Profile" value={profile} current={profile} options={['common', 'power', 'bot']} onChange={setProfile} />
                        <ControlGroup label="Device" value={device} current={device} options={['desktop', 'mobile']} onChange={setDevice} />
                        <ControlGroup label="Network" value={network} current={network} options={['fiber', '4g', '3g']} onChange={setNetwork} />
                        <ControlGroup label="Region" value={location} current={location} options={['BR', 'US', 'EU']} onChange={setLocation} />
                      </div>
                    </div>

                    {/* Status Terminal (Mini) */}
                    <div className="lg:col-span-4 bg-[#0a0a0a] border border-white/5 rounded-2xl overflow-hidden flex flex-col h-full shadow-2xl relative">
                      <div className="bg-white/5 px-4 py-3 flex items-center justify-between border-b border-white/5">
                        <div className="flex items-center gap-2">
                          <div className="w-1.5 h-1.5 rounded-full bg-cyan-500 shadow-[0_0_8px_rgba(6,182,212,0.5)] animate-pulse"></div>
                          <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Live_Intelligence</span>
                        </div>
                        <TerminalIcon size={14} className="text-gray-600" />
                      </div>
                      <div className="flex-1 p-5 font-mono text-[10px] space-y-2 overflow-y-auto scrollbar-hide max-h-[300px]">
                        {logs.length === 0 ? (
                          <div className="text-zinc-800 flex flex-col items-center justify-center h-full gap-4 py-12">
                            <Activity className="opacity-10" size={32} />
                            <span className="font-bold tracking-[0.2em]">WAITING_FOR_INPUT</span>
                          </div>
                        ) : (
                          logs.map((log, i) => (
                            <motion.div initial={{ opacity: 0, x: -5 }} animate={{ opacity: 1, x: 0 }} key={i} className="flex gap-3">
                              <span className="text-cyan-500/30">/</span>
                              <span className={log.includes('WARN') ? 'text-yellow-500/80' : 'text-zinc-400'}>{log}</span>
                            </motion.div>
                          ))
                        )}
                        <div ref={terminalEndRef} />
                      </div>
                    </div>
                  </div>

                  {/* Main Result Display */}
                  <div className="space-y-6">
                    <AnimatePresence mode="wait">
                      {result && !loading ? (
                        <motion.div initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                          {/* Central Verdict Component */}
                          <div className="xl:col-span-4 bg-gradient-to-b from-cyan-500/10 to-transparent border border-cyan-500/20 rounded-[2rem] p-10 flex flex-col items-center text-center relative overflow-hidden group">
                            <div className="absolute top-0 right-0 p-6 print:hidden flex gap-2">
                              <button onClick={() => openGuide(result)} className="p-3 bg-cyan-500/10 rounded-xl border border-cyan-500/20 hover:bg-cyan-500/20 transition-colors text-cyan-500" title="Deployment Guide">
                                <FileCode size={18} />
                              </button>
                              <button onClick={saveConfig} className="p-3 bg-white/5 rounded-xl border border-white/5 hover:bg-white/10 transition-colors">
                                <Save size={18} />
                              </button>
                            </div>

                            <div className="text-[10px] font-black tracking-[0.5em] text-cyan-500 uppercase mb-12">SECURITY_THRESHOLD</div>

                            <div className="relative">
                              <div className="text-[12rem] font-black leading-none tracking-tighter text-white drop-shadow-[0_0_50px_rgba(255,255,255,0.1)]">
                                {result.recommendedLimit}
                              </div>
                              <div className="absolute -right-12 bottom-4 text-cyan-500 font-black text-2xl tracking-tighter">RPM</div>
                            </div>

                            <div className="mt-12 w-full grid grid-cols-3 gap-2 bg-black/40 p-2 rounded-2xl border border-white/5">
                              <MetricMini label="PROF" val={result.profile} />
                              <MetricMini label="DEV" val={result.device} />
                              <MetricMini label="NET" val={result.network} />
                            </div>
                          </div>

                          {/* Burst Analysis Multi-Card */}
                          <div className="xl:col-span-8 space-y-6">
                            <div className="bg-[#0a0a0a] border border-white/5 rounded-[2rem] p-10 h-full flex flex-col shadow-2xl">
                              <div className="flex items-center justify-between mb-16">
                                <div className="flex items-center gap-4">
                                  <div className="w-10 h-10 rounded-xl bg-blue-500/10 flex items-center justify-center text-blue-400">
                                    <Activity size={20} />
                                  </div>
                                  <div className="space-y-1">
                                    <h3 className="text-xl font-black tracking-tight uppercase">Burst Pressure Analysis</h3>
                                    <p className="text-[10px] text-gray-600 font-bold uppercase tracking-widest">Peak Request Density Visualization</p>
                                  </div>
                                </div>
                                <button onClick={() => window.print()} className="flex items-center gap-2 bg-zinc-900 border border-white/5 hover:border-white/10 px-6 py-3 rounded-xl text-xs font-black uppercase tracking-widest transition-all print:hidden">
                                  <Download size={14} /> Full Audit Report
                                </button>
                              </div>

                              <div className="flex-1 flex items-end gap-2 h-48 mb-8">
                                {result.timeline.map((point, i) => (
                                  <motion.div
                                    key={i}
                                    initial={{ height: 0 }}
                                    animate={{ height: `${Math.min((point.count / 30) * 100, 100)}%` }}
                                    className={`flex-1 rounded-t-sm group relative transition-colors ${point.count > 15 ? 'bg-cyan-500' : 'bg-zinc-800'} ${point.count > 25 ? 'bg-red-500' : ''}`}
                                  >
                                    <div className="absolute -top-10 left-1/2 -translate-x-1/2 bg-white text-black text-[9px] font-black px-2 py-0.5 rounded shadow-xl opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap z-50">
                                      {point.count} REQS/SEC
                                    </div>
                                  </motion.div>
                                ))}
                              </div>
                              <div className="flex justify-between text-[10px] font-black text-zinc-700 tracking-widest uppercase border-t border-white/5 pt-6">
                                <span>INITIAL_INGESTION_SEQUENCE</span>
                                <span>USER_INTERACTION_STRESS</span>
                              </div>
                            </div>
                          </div>
                        </motion.div>
                      ) : loading ? (
                        <div className="space-y-6">
                          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                            {/* Live Viewfinder */}
                            <div className="lg:col-span-1 bg-[#0a0a0a] border border-white/5 rounded-[2rem] overflow-hidden flex flex-col min-h-[450px] shadow-2xl relative group">
                              {currentFrame ? (
                                <>
                                  <img
                                    src={`data:image/jpeg;base64,${currentFrame}`}
                                    className="w-full h-full object-cover opacity-60 transition-opacity duration-500"
                                    alt="Live Simulation"
                                  />
                                  <div className="absolute inset-0 bg-gradient-to-t from-black via-transparent to-transparent"></div>
                                  <div className="absolute top-6 left-6 flex items-center gap-3 bg-red-600 px-4 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-[0.2em] shadow-lg animate-pulse">
                                    <div className="w-2 h-2 rounded-full bg-white"></div>
                                    LIVE_AUDIT_FEED
                                  </div>
                                </>
                              ) : (
                                <div className="flex-1 flex flex-col items-center justify-center p-12 text-center">
                                  <div className="relative mb-10">
                                    <div className="w-48 h-48 border-[2px] border-cyan-500/10 border-t-cyan-500 rounded-full animate-spin"></div>
                                    <div className="absolute inset-0 flex items-center justify-center">
                                      <Fingerprint className="text-cyan-500 animate-pulse" size={48} />
                                    </div>
                                  </div>
                                  <h3 className="text-2xl font-black tracking-tighter uppercase italic mb-2">Initializing_Stream</h3>
                                  <p className="text-[10px] text-zinc-600 font-bold uppercase tracking-[0.2em]">Syncing Remote Browser Container...</p>
                                </div>
                              )}
                            </div>

                            {/* Live Terminal (Expanded) */}
                            <div className="lg:col-span-2 bg-[#050505] border border-white/5 rounded-[2rem] overflow-hidden flex flex-col shadow-2xl">
                              <div className="bg-white/5 px-6 py-4 flex items-center justify-between border-b border-white/5">
                                <div className="flex items-center gap-3">
                                  <div className="w-1.5 h-1.5 rounded-full bg-cyan-500 animate-ping"></div>
                                  <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Enterprise Console Output</span>
                                </div>
                                <TerminalIcon size={16} className="text-gray-600" />
                              </div>
                              <div className="flex-1 p-8 font-mono text-[11px] space-y-2 overflow-y-auto scrollbar-hide">
                                {logs.map((log, i) => (
                                  <motion.div initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} key={i} className="flex gap-4">
                                    <span className="text-zinc-800 select-none w-8">{i.toString().padStart(3, '0')}</span>
                                    <span className={log.includes('[ACTION]') ? 'text-cyan-400 font-bold' : 'text-zinc-500'}>{log}</span>
                                  </motion.div>
                                ))}
                                <div ref={terminalEndRef} />
                              </div>
                            </div>
                          </div>
                        </div>
                      ) : null}

                    </AnimatePresence>

                    {result && !loading && (
                      <div className="space-y-6">
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-6">
                          <StatsCard icon={Zap} label="Init Requests" val={result.initialRequests} />
                          <StatsCard icon={Layers} label="Init Payload" val={formatBytes(result.initialDataTransfer)} />
                          <StatsCard icon={MousePointer2} label="Action Cost" val={result.userActionRequests} sub="Reqs/Action" />
                          {result.scannedPaths ? (
                            <StatsCard icon={Globe} label="Paths Auditados" val={result.scannedPaths} sub="Caminhos" />
                          ) : (
                            <StatsCard icon={BarChart3} label="Data Delta" val={formatBytes(result.userActionDataTransfer)} />
                          )}
                        </div>

                        {result.pathResults && result.pathResults.length > 0 && (
                          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="bg-[#0a0a0a] border border-white/5 rounded-[2rem] overflow-hidden shadow-2xl">
                            <div className="px-8 py-6 border-b border-white/5 flex items-center gap-4">
                              <div className="w-10 h-10 rounded-xl bg-cyan-500/10 flex items-center justify-center">
                                <Globe className="text-cyan-500" size={18} />
                              </div>
                              <div>
                                <h3 className="text-lg font-black tracking-tight uppercase">Path Breakdown</h3>
                                <p className="text-[10px] text-zinc-600 font-bold uppercase tracking-widest">Análise Individual por Rota</p>
                              </div>
                            </div>
                            <div className="overflow-x-auto">
                              <table className="w-full">
                                <thead>
                                  <tr className="border-b border-white/5">
                                    <th className="text-left px-8 py-4 text-[9px] font-black text-zinc-700 uppercase tracking-[0.2em]">Path</th>
                                    <th className="text-right px-6 py-4 text-[9px] font-black text-zinc-700 uppercase tracking-[0.2em]">Requests</th>
                                    <th className="text-right px-6 py-4 text-[9px] font-black text-zinc-700 uppercase tracking-[0.2em]">RPM</th>
                                    <th className="text-right px-8 py-4 text-[9px] font-black text-zinc-700 uppercase tracking-[0.2em]">Risk</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {[{ path: '/ (root)', fullUrl: result.url, initialRequests: result.initialRequests, recommendedLimit: Math.round(result.recommendedLimit * 0.9), riskLevel: result.recommendedLimit > 250 ? 'high' : result.recommendedLimit > 120 ? 'medium' : 'low' as any }, ...result.pathResults].map((pr, i) => (
                                    <motion.tr key={i} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.05 }} className="border-b border-white/[0.03] hover:bg-white/[0.02] transition-colors group">
                                      <td className="px-8 py-5 font-mono text-xs font-bold text-zinc-300 group-hover:text-white transition-colors">{pr.path}</td>
                                      <td className="px-6 py-5 text-right text-xs font-black text-zinc-500">{pr.initialRequests}</td>
                                      <td className="px-6 py-5 text-right">
                                        <span className="text-sm font-black text-white">{pr.recommendedLimit}</span>
                                        <span className="text-[9px] font-bold text-zinc-600 ml-1">RPM</span>
                                      </td>
                                      <td className="px-8 py-5 text-right">
                                        <span className={`text-[9px] font-black px-3 py-1 rounded uppercase tracking-[0.15em] ${pr.riskLevel === 'high' ? 'bg-red-500/10 text-red-400 border border-red-500/20' :
                                          pr.riskLevel === 'medium' ? 'bg-yellow-500/10 text-yellow-400 border border-yellow-500/20' :
                                            'bg-green-500/10 text-green-400 border border-green-500/20'
                                          }`}>{pr.riskLevel}</span>
                                      </td>
                                    </motion.tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </motion.div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Audit Evidence Panel */}
                  {result && !loading && result.auditEvidence && (
                    <motion.div initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }} className="space-y-6">

                      {/* Login Page Alert */}
                      {result.auditEvidence.loginPagesFound.length > 0 && (
                        <div className="border border-red-500/30 bg-red-500/5 rounded-[2rem] p-8 flex items-start gap-6">
                          <div className="w-12 h-12 rounded-2xl bg-red-500/20 flex items-center justify-center flex-shrink-0 mt-1">
                            <AlertCircle className="text-red-400" size={24} />
                          </div>
                          <div className="space-y-3">
                            <h3 className="text-lg font-black tracking-tight uppercase text-red-400">⚠ Login Page Detected</h3>
                            <p className="text-sm text-zinc-400 font-bold leading-relaxed">
                              O scanner detectou <strong className="text-white">{result.auditEvidence.loginPagesFound.length}</strong> página(s) de autenticação: <strong className="font-mono text-red-300">{result.auditEvidence.loginPagesFound.join(', ')}</strong>.
                              Aplicar o rate limit global a essas rotas seria um erro de segurança grave.
                            </p>
                            <div className="flex items-center gap-4 pt-2">
                              <div className="bg-red-900/30 border border-red-500/30 rounded-xl px-6 py-3 text-center">
                                <div className="text-2xl font-black text-red-400">15</div>
                                <div className="text-[8px] font-black text-red-500/60 uppercase tracking-widest">RPM recomendado</div>
                              </div>
                              <p className="text-xs text-zinc-500 font-bold">Proteção contra ataques de <strong>brute-force</strong> e <strong>credential stuffing</strong>. Padrão OWASP.</p>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Audit Evidence Card */}
                      <div className="bg-[#0a0a0a] border border-white/5 rounded-[2rem] overflow-hidden shadow-2xl">
                        <div className="px-8 py-6 border-b border-white/5 flex items-center gap-4">
                          <div className="w-10 h-10 rounded-xl bg-zinc-800 flex items-center justify-center">
                            <CheckCircle2 className="text-zinc-400" size={18} />
                          </div>
                          <div>
                            <h3 className="text-lg font-black tracking-tight uppercase">Audit Evidence</h3>
                            <p className="text-[10px] text-zinc-600 font-bold uppercase tracking-widest">Prova técnica do cálculo — apta para revisão de gestão</p>
                          </div>
                          <div className="ml-auto text-[10px] font-black text-zinc-700 uppercase tracking-widest font-mono">
                            Duração: {(result.auditEvidence.scanDurationMs / 1000).toFixed(1)}s
                          </div>
                        </div>
                        <div className="p-8 grid grid-cols-1 md:grid-cols-3 gap-8">
                          <div className="space-y-1">
                            <p className="text-[9px] font-black text-zinc-700 uppercase tracking-widest">Carga Inicial (L)</p>
                            <p className="text-3xl font-black text-white">{result.auditEvidence.rootInitialRequests}</p>
                            <p className="text-[10px] text-zinc-600">requisições no carregamento da raiz</p>
                          </div>
                          <div className="space-y-1">
                            <p className="text-[9px] font-black text-zinc-700 uppercase tracking-widest">Delta de Ação (Δ × F)</p>
                            <p className="text-3xl font-black text-white">{result.auditEvidence.rootActionRequests} <span className="text-zinc-600 text-lg">× {result.auditEvidence.actionsPerMin}</span></p>
                            <p className="text-[10px] text-zinc-600">reqs extras × ações por minuto</p>
                          </div>
                          <div className="space-y-1">
                            <p className="text-[9px] font-black text-zinc-700 uppercase tracking-widest">Buffer de Segurança (B)</p>
                            <p className="text-3xl font-black text-white">{result.auditEvidence.safetyBuffer}×</p>
                            <p className="text-[10px] text-zinc-600">fator de segurança aplicado</p>
                          </div>
                        </div>
                        <div className="px-8 pb-8 space-y-4">
                          <div className="bg-black/40 border border-white/5 rounded-2xl p-6 font-mono">
                            <p className="text-[9px] font-black text-zinc-700 uppercase tracking-widest mb-3">Fórmula Aplicada</p>
                            <p className="text-base font-black text-cyan-400">
                              ({result.auditEvidence.formula}) = <span className="text-zinc-400">{result.auditEvidence.rootRpm} RPM (raiz)</span>
                            </p>
                            <div className="mt-3 pt-3 border-t border-white/5 flex flex-wrap items-center gap-6">
                              <p className="text-[10px] text-zinc-500">Path mais pesado: <strong className="text-zinc-300 font-mono">{result.auditEvidence.worstPath}</strong></p>
                              <p className="text-[10px] text-zinc-500">Requisições observadas: <strong className="text-zinc-300">{result.auditEvidence.totalRequestsObserved}</strong></p>
                              <p className="text-[10px] text-zinc-500">Paths auditados: <strong className="text-zinc-300">{result.scannedPaths}</strong></p>
                            </div>
                          </div>
                          <div className="flex items-center gap-4">
                            <div className="flex-1 bg-black/30 rounded-xl p-4 border border-white/5">
                              <p className="text-[9px] font-black text-zinc-700 uppercase tracking-widest mb-1">RPM da Raiz</p>
                              <p className="text-2xl font-black text-zinc-300">{result.auditEvidence.rootRpm}</p>
                            </div>
                            <ChevronRight className="text-zinc-700" size={24} />
                            <div className="flex-1 bg-cyan-500/5 rounded-xl p-4 border border-cyan-500/20">
                              <p className="text-[9px] font-black text-cyan-700 uppercase tracking-widest mb-1">RPM Global (pior caso)</p>
                              <p className="text-2xl font-black text-cyan-400">{result.auditEvidence.globalRpm}</p>
                            </div>
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  )}

                  {/* Audit Archive: The Data Lake */}
                  {savedConfigs.length > 0 && (
                    <section className="pt-24 space-y-10">
                      <div className="flex items-center gap-6">
                        <div className="p-3 bg-zinc-900 border border-white/5 rounded-2xl">
                          <Server size={24} className="text-zinc-500" />
                        </div>
                        <div className="flex-1">
                          <h2 className="text-3xl font-black tracking-tight text-white uppercase italic">Audit Registry</h2>
                          <p className="text-xs text-zinc-600 font-bold uppercase tracking-widest">Historical Compliance Records</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-4">
                        {savedConfigs.map((config, idx) => {
                          const id = `${config.url}-${config.profile}-${config.device}-${config.network}-${config.location}`;
                          return (
                            <motion.div layout key={id} className="bg-[#080808] border border-white/5 hover:border-cyan-500/20 rounded-2xl p-6 transition-all group">
                              <div className="flex flex-col xl:flex-row items-start xl:items-center gap-8">
                                <div className="bg-zinc-950 p-6 rounded-2xl border border-white/5 flex flex-col items-center justify-center min-w-[120px]">
                                  <span className="text-2xl font-black text-white">{config.recommendedLimit}</span>
                                  <span className="text-[8px] font-black text-cyan-500 uppercase tracking-widest">RPM</span>
                                </div>
                                <div className="flex-1 min-w-0 space-y-2">
                                  <div className="flex items-center gap-3">
                                    <span className="text-[10px] bg-zinc-900 border border-white/5 text-zinc-500 px-3 py-1 rounded font-black uppercase tracking-widest italic">{config.profile}</span>
                                    <span className="text-[10px] bg-zinc-900 border border-white/5 text-cyan-500/70 px-3 py-1 rounded font-black uppercase tracking-widest italic">{config.device} • {config.network}</span>
                                  </div>
                                  <h3 className="text-2xl font-black tracking-tight truncate font-mono text-zinc-300 transition-colors group-hover:text-white">
                                    {config.url.replace(/https?:\/\//, '').replace(/\/$/, '')}
                                  </h3>
                                </div>
                                <div className="flex flex-wrap items-center gap-2 print:hidden">
                                  <ActionBtn icon={FileCode} active={false} onClick={() => openGuide(config)} title="Deploy Guide" />
                                  <ActionBtn icon={Download} active={copiedIndex === `${id}-report`} onClick={() => copySnippet(config, 'report', id)} />

                                  <button onClick={() => deleteConfig(config)} className="p-4 bg-zinc-950 rounded-xl border border-white/5 text-zinc-700 hover:text-red-500 hover:bg-red-500/5 transition-all ml-4">
                                    <Trash2 size={18} />
                                  </button>
                                </div>
                              </div>
                            </motion.div>
                          );
                        })}
                      </div>
                    </section>
                  )}
                </motion.div>
              </AnimatePresence>
            ) : (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="max-w-4xl mx-auto space-y-16 py-12">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <PremiumInfo icon={Activity} title="Dynamic Stress Simulation" desc="Não medimos apenas carregamento; estressamos o alvo com interações humanas reais para capturar deltas de tráfego de precisão." />
                  <PremiumInfo icon={Shield} title="Multi-Provider Alignment" desc="Gere exportações otimizadas para os maiores provedores de segurança do mundo em um único clique." />
                </div>

                <div className="space-y-12">
                  <div className="bg-[#0a0a0a] border border-white/5 p-16 rounded-[4rem] text-center shadow-2xl relative overflow-hidden">
                    <div className="absolute top-0 left-0 w-full h-[1px] bg-gradient-to-r from-transparent via-cyan-500/50 to-transparent"></div>
                    <h3 className="text-[10px] font-black tracking-[1em] text-zinc-700 uppercase mb-12">Algebraic Threshold Algorithm</h3>
                    <div className="text-5xl md:text-7xl font-black tracking-tighter text-white font-mono mb-12 italic">
                      (L + (Δ × F)) × B
                    </div>
                    <div className="flex flex-wrap justify-center gap-12 text-[10px] font-black text-zinc-600 tracking-widest">
                      <p>L: Static Ingest</p>
                      <p>Δ: Delta Load</p>
                      <p>F: Human Scalar</p>
                      <p>B: Sec Buffer</p>
                    </div>
                  </div>

                  <div className="space-y-8">
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 flex items-center justify-center text-cyan-500">
                        <Monitor size={24} />
                      </div>
                      <h3 className="text-3xl font-black tracking-tighter uppercase italic text-white underline decoration-cyan-500/30 underline-offset-8">Manual Calculation Guide</h3>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                      <ManualStep
                        num="01"
                        title="Audit Carga Estática"
                        desc="Abra o F12 (Network), limpe o cache e conte o total de requisições do load inicial (L)."
                      />
                      <ManualStep
                        num="02"
                        title="Medir Delta de Ação"
                        desc="Interaja com o site (scroll/clique) e veja o aumento de requisições para cada ação (Δ)."
                      />
                      <ManualStep
                        num="03"
                        title="Escalar por Usuário"
                        desc="Defina a intensidade do usuário (F) e aplique o buffer de segurança (B) para o RPM final."
                      />
                    </div>
                  </div>
                </div>

              </motion.div>
            )}
          </div>
        </main >
      </div >

      <AnimatePresence>
        {showGuide && guideConfig && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 md:p-8">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowGuide(false)}
              className="absolute inset-0 bg-black/90 backdrop-blur-xl"
            ></motion.div>
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-4xl bg-[#0a0a0a] border border-white/10 rounded-[2.5rem] overflow-hidden shadow-2xl flex flex-col max-h-[90vh] z-10"
            >
              <div className="p-8 border-b border-white/5 flex items-center justify-between bg-white/[0.02]">
                <div className="flex items-center gap-4">
                  <div className="p-3 bg-cyan-500/10 rounded-xl">
                    <FileCode className="text-cyan-500" size={24} />
                  </div>
                  <div>
                    <h3 className="text-2xl font-black tracking-tight uppercase italic">Step-by-Step Deployment</h3>
                    <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest">Configuring {guideConfig.url.replace(/https?:\/\//, '')} • {guideConfig.recommendedLimit} RPM</p>
                  </div>
                </div>
                <button
                  onClick={() => setShowGuide(false)}
                  className="p-4 hover:bg-white/5 rounded-full transition-colors text-zinc-500 hover:text-white"
                >
                  <Trash2 size={24} className="rotate-45" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-8 space-y-12 scrollbar-hide">
                <WafSection
                  title="Cloudflare WAF"
                  icon={Globe}
                  steps={[
                    { t: "Acesse o Painel", d: "Entre na conta Cloudflare e selecione o domínio alvo." },
                    { t: "Navegação", d: "Vá em Security > WAF > Rate Limiting Rules." },
                    { t: "Criar Regra", d: "Clique em Create Rate Limiting Rule e defina um nome (ex: Audit-Security)." },
                    { t: "Expressão", d: '(http.host eq "' + new URL(guideConfig.url).hostname + '")', code: true },
                    { t: "Configurar Taxa", d: "Em Rate, defina " + guideConfig.recommendedLimit + " requisições por 1 minuto." },
                    { t: "Ação", d: "Selecione Block ou Managed Challenge e salve." }
                  ]}
                />

                <WafSection
                  title="AWS WAF"
                  icon={Shield}
                  steps={[
                    { t: "Web ACL", d: "Abra o console AWS WAF e selecione sua Web ACL ativa." },
                    { t: "Adicionar Regra", d: "Vá em Rules > Add Rules > Add my own rules." },
                    { t: "Tipo de Regra", d: "Selecione Rate-based rule." },
                    { t: "Threshold", d: "Defina o Rate Limit como " + guideConfig.recommendedLimit + " e o escopo para IP." },
                    { t: "Ação", d: "Configure o Action para Block e finalize clicando em Add Rule." }
                  ]}
                />

                <WafSection
                  title="Nginx Server"
                  icon={Server}
                  steps={[
                    { t: "Definir Zona", d: "No bloco http do nginx.conf, adicione a zona de limite:", code: true, val: `limit_req_zone $binary_remote_addr zone=audit_zone:10m rate=${guideConfig.recommendedLimit}r/m;` },
                    { t: "Aplicar Limite", d: "No bloco server ou location do seu site, aplique a regra:", code: true, val: `limit_req zone=audit_zone burst=20 nodelay;` },
                    { t: "Reiniciar", d: "Teste a config com 'nginx -t' e reinicie com 'sudo nginx -s reload'." }
                  ]}
                />
              </div>

              <div className="p-8 bg-zinc-950 border-t border-white/5 flex justify-end">
                <button
                  onClick={() => setShowGuide(false)}
                  className="bg-white text-black font-black px-10 py-4 rounded-2xl hover:bg-zinc-200 transition-all uppercase tracking-tighter shadow-[0_0_30px_rgba(255,255,255,0.1)]"
                >
                  Entendido_Protocolo
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>


      {/* Print Header */}
      <div className="hidden print:block fixed top-0 left-0 w-full p-12 border-b-4 border-black text-black">
        <h1 className="text-4xl font-black uppercase text-center">Security Audit Protocol</h1>
        <div className="mt-4 flex justify-between font-mono text-xs font-bold">
          <span>GEN_SYS: ANTIGRAVITY_AUDITOR_V4</span>
          <span>TIMESTAMP: {new Date().toISOString()}</span>
        </div>
      </div>
    </div >
  );
}

function NavIcon({ active, onClick, icon: Icon }: any) {
  return (
    <button
      onClick={onClick}
      className={`p-4 rounded-xl transition-all relative group ${active ? 'bg-cyan-500/10 text-cyan-500' : 'text-zinc-600 hover:text-zinc-400'}`}
    >
      <Icon size={20} />
      {active && <motion.div layoutId="nav-active" className="absolute inset-y-0 -left-[1px] w-[2px] bg-cyan-500 shadow-[2px_0_10px_cyan]"></motion.div>}
    </button>
  );
}

function ControlGroup({ label, options, current, onChange }: any) {
  return (
    <div className="bg-[#0a0a0a] border border-white/5 rounded-2xl p-4 flex flex-col gap-3">
      <span className="text-[8px] font-black text-gray-700 uppercase tracking-widest ml-1">{label}</span>
      <div className="flex gap-1.5">
        {options.map((opt: string) => (
          <button
            key={opt}
            onClick={() => onChange(opt)}
            className={`flex-1 py-2 text-[10px] font-black uppercase tracking-tighter rounded-lg border transition-all ${current === opt ? 'bg-zinc-100 text-black border-transparent' : 'bg-transparent border-white/5 text-zinc-700 hover:border-white/20'}`}
          >
            {opt}
          </button>
        ))}
      </div>
    </div>
  );
}

function StatsCard({ icon: Icon, label, val, sub }: any) {
  return (
    <div className="bg-[#0a0a0a] border border-white/5 rounded-2xl p-6 flex flex-col gap-4 group hover:bg-white/[0.01] transition-all">
      <div className="flex items-center justify-between">
        <span className="text-[9px] font-black text-zinc-600 uppercase tracking-widest">{label}</span>
        <Icon size={14} className="text-zinc-800 group-hover:text-cyan-500 transition-colors" />
      </div>
      <div className="flex items-end gap-2">
        <span className="text-2xl font-black text-white leading-none">{val}</span>
        {sub && <span className="text-[8px] font-bold text-zinc-700 uppercase mb-1">{sub}</span>}
      </div>
    </div>
  );
}

function MetricMini({ label, val }: any) {
  return (
    <div className="flex flex-col items-center">
      <span className="text-[7px] font-black text-zinc-700 uppercase mb-1">{label}</span>
      <span className="text-[10px] font-bold text-zinc-300 uppercase">{val}</span>
    </div>
  );
}

function ActionBtn({ icon: Icon, active, onClick }: any) {
  return (
    <button
      onClick={onClick}
      className={`p-4 bg-zinc-950 rounded-xl border transition-all ${active ? 'bg-cyan-500/10 border-cyan-500/40 text-cyan-400 shadow-[0_0_15px_rgba(6,182,212,0.1)]' : 'border-white/5 text-zinc-700 hover:text-zinc-500 hover:border-white/10'}`}
    >
      {active ? <CheckCircle2 size={18} /> : <Icon size={18} />}
    </button>
  );
}

function TabMobile({ active, onClick, label }: any) {
  return (
    <button
      onClick={onClick}
      className={`px-6 py-2 rounded-full text-[10px] font-black uppercase tracking-[0.2em] border transition-all ${active ? 'bg-cyan-600 text-black border-transparent' : 'bg-transparent border-white/10 text-zinc-600'}`}
    >
      {label}
    </button>
  );
}

function PremiumInfo({ icon: Icon, title, desc }: any) {
  return (
    <div className="space-y-6">
      <div className="w-16 h-16 rounded-[2rem] bg-zinc-100 flex items-center justify-center text-black">
        <Icon size={28} />
      </div>
      <h3 className="text-3xl font-black tracking-tighter uppercase italic text-white">{title}</h3>
      <p className="text-zinc-600 text-lg leading-relaxed">{desc}</p>
    </div>
  );
}

function formatBytes(bytes: number) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function ManualStep({ num, title, desc }: { num: string, title: string, desc: string }) {
  return (
    <div className="bg-[#0a0a0a] border border-white/5 p-8 rounded-3xl relative group hover:border-cyan-500/30 transition-all">
      <div className="text-4xl font-black text-white/5 group-hover:text-cyan-500/10 transition-colors absolute top-4 right-6">{num}</div>
      <h4 className="text-lg font-black text-white mb-2 uppercase tracking-tight">{title}</h4>
      <p className="text-xs text-zinc-500 font-bold leading-relaxed">{desc}</p>
    </div>
  );
}

function WafSection({ title, icon: Icon, steps }: { title: string, icon: any, steps: any[] }) {
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Icon className="text-zinc-600" size={18} />
        <h4 className="text-xl font-black tracking-tight text-white uppercase italic">{title}</h4>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {steps.map((step, i) => (
          <div key={i} className="bg-white/[0.02] border border-white/5 p-5 rounded-2xl space-y-2">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-black text-cyan-500/50 uppercase tracking-widest">Step_{i + 1}</span>
              <h5 className="text-[11px] font-black text-zinc-300 uppercase tracking-tight">{step.t}</h5>
            </div>
            <p className={`text-[10px] leading-relaxed ${step.code ? 'font-mono text-cyan-400 bg-cyan-900/10 p-2 rounded' : 'text-zinc-500 font-bold'}`}>
              {step.val || step.d}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}



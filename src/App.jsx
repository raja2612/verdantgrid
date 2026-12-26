import React, { useState, useEffect, useMemo } from "react";
import {
  Zap,
  Sun,
  BatteryCharging,
  Activity,
  Sliders,
  AlertTriangle,
  CheckCircle2,
  RotateCcw,
  Download,
  Menu,
  X,
  ArrowUpRight,
  Cpu,
  ShieldCheck,
} from "lucide-react";

/**
 * VerdantGrid — Microgrid & Renewable Dispatch Studio
 * Single-file portfolio-grade energy operations web application.
 * Palette: Crisp Daylight Slate (#F4F6F5), Carbon Ink (#0F172A), Signal Amber (#D97706), Grid Teal (#0D9488).
 */

const STORAGE_KEY = "verdantgrid_state_v1";

const INITIAL_FEEDERS = [
  { id: "F-01", name: "North Campus Solar Array", type: "Solar", capacityKw: 420, outputKw: 318, status: "Online", priority: 1 },
  { id: "F-02", name: "Harbor Wind Turbine Cluster", type: "Wind", capacityKw: 300, outputKw: 214, status: "Online", priority: 2 },
  { id: "F-03", name: "Lithium-Iron Storage Bank A", type: "Battery", capacityKw: 250, outputKw: 110, status: "Discharging", priority: 1 },
  { id: "F-04", name: "Civic Hospital Critical Bus", type: "Load", capacityKw: 280, outputKw: 235, status: "Critical", priority: 1 },
  { id: "F-05", name: "Cold-Chain Logistics Hub", type: "Load", capacityKw: 220, outputKw: 178, status: "Active", priority: 2 },
  { id: "F-06", name: "Municipal EV Fast-Charge Yard", type: "Load", capacityKw: 190, outputKw: 129, status: "Active", priority: 3 },
];

const INITIAL_LOGS = [
  { id: "LOG-401", time: "20:12 IST", feeder: "F-03", event: "Auto-balanced battery discharge to 110 kW", severity: "info" },
  { id: "LOG-402", time: "19:45 IST", feeder: "F-01", event: "Solar irradiance dip (-11%) compensated by wind", severity: "warn" },
  { id: "LOG-403", time: "19:10 IST", feeder: "F-04", event: "Critical bus voltage nominal at 230.4V", severity: "ok" },
];

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.feeders)) return parsed;
    }
  } catch (err) {
    console.warn("VerdantGrid state load error:", err);
  }
  return {
    feeders: INITIAL_FEEDERS,
    batterySoc: 74, // %
    gridImportCapKw: 120,
    logs: INITIAL_LOGS,
  };
}

export default function App() {
  const [state, setState] = useState(loadState);
  const [view, setView] = useState("dispatch"); // dispatch | feeders | telemetry
  const [mobileOpen, setMobileOpen] = useState(false);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.warn("VerdantGrid state save error:", err);
    }
  }, [state]);

  const notify = (msg) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2600);
  };

  const pushLog = (feeder, event, severity = "info") => ({
    id: `LOG-${Date.now().toString().slice(-4)}`,
    time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    feeder,
    event,
    severity,
  });

  const metrics = useMemo(() => {
    const generationKw = state.feeders
      .filter((f) => ["Solar", "Wind", "Battery"].includes(f.type) && f.status !== "Offline")
      .reduce((sum, f) => sum + f.outputKw, 0);

    const demandKw = state.feeders
      .filter((f) => f.type === "Load" && f.status !== "Offline")
      .reduce((sum, f) => sum + f.outputKw, 0);

    const netBalanceKw = generationKw - demandKw;
    const gridImportKw = netBalanceKw < 0 ? Math.abs(netBalanceKw) : 0;
    const gridExportKw = netBalanceKw > 0 ? netBalanceKw : 0;
    const renewableShare = demandKw > 0 ? Math.min(100, Math.round((generationKw / demandKw) * 100)) : 100;
    const overCap = gridImportKw > state.gridImportCapKw;
    const carbonSavedKg = Math.round(generationKw * 0.42);

    return {
      generationKw,
      demandKw,
      netBalanceKw,
      gridImportKw,
      gridExportKw,
      renewableShare,
      overCap,
      carbonSavedKg,
    };
  }, [state.feeders, state.gridImportCapKw]);

  const updateFeederOutput = (id, nextOutput) => {
    setState((prev) => ({
      ...prev,
      feeders: prev.feeders.map((f) => (f.id === id ? { ...f, outputKw: Number(nextOutput) } : f)),
    }));
  };

  const toggleFeederOnline = (id) => {
    setState((prev) => {
      const target = prev.feeders.find((f) => f.id === id);
      if (!target) return prev;
      const goingOffline = target.status !== "Offline";
      const nextStatus = goingOffline
        ? "Offline"
        : target.type === "Battery"
        ? "Discharging"
        : target.type === "Load"
        ? "Active"
        : "Online";
      const nextOutput = goingOffline ? 0 : Math.min(target.capacityKw, Math.round(target.capacityKw * 0.65));

      return {
        ...prev,
        feeders: prev.feeders.map((f) =>
          f.id === id ? { ...f, status: nextStatus, outputKw: nextOutput } : f
        ),
        logs: [
          pushLog(id, goingOffline ? `${target.name} isolated from bus` : `${target.name} re-synchronized`, goingOffline ? "warn" : "ok"),
          ...prev.logs.slice(0, 19),
        ],
      };
    });
    notify(`Updated feeder bus state for ${id}.`);
  };

  const runAutoBalance = () => {
    setState((prev) => {
      const updated = prev.feeders.map((f) => {
        if (f.status === "Offline") return f;
        if (f.id === "F-03") {
          return { ...f, status: "Discharging", outputKw: Math.min(f.capacityKw, 195) };
        }
        if (f.id === "F-06" && f.priority === 3) {
          return { ...f, outputKw: Math.max(40, f.outputKw - 45) };
        }
        return f;
      });
      return {
        ...prev,
        batterySoc: Math.max(15, prev.batterySoc - 6),
        feeders: updated,
        logs: [
          pushLog("BUS-0", "Auto-balance shifted battery to 195 kW and trimmed EV yard load", "ok"),
          ...prev.logs.slice(0, 19),
        ],
      };
    });
    notify("Microgrid auto-balanced.");
  };

  const handleExportTelemetry = () => {
    const headers = ["ID", "Name", "Type", "Priority", "Status", "Output_kW", "Capacity_kW"];
    const rows = state.feeders.map((f) => [
      f.id,
      `"${f.name}"`,
      f.type,
      f.priority,
      f.status,
      f.outputKw,
      f.capacityKw,
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "verdantgrid-dispatch.csv";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    notify("Exported feeder telemetry CSV.");
  };

  const handleReset = () => {
    const fresh = {
      feeders: INITIAL_FEEDERS,
      batterySoc: 74,
      gridImportCapKw: 120,
      logs: INITIAL_LOGS,
    };
    setState(fresh);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (_) {}
    notify("Reset VerdantGrid simulation.");
  };

  return (
    <div className="min-h-screen bg-[#F4F6F5] text-[#0F172A] font-sans antialiased flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen((v) => !v)}
              className="md:hidden p-2 rounded-lg border border-slate-200 text-slate-700"
              aria-label="Toggle menu"
            >
              {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <div className="h-9 w-9 rounded-xl bg-[#0D9488] text-white flex items-center justify-center shadow-xs">
              <Zap className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold tracking-tight text-base">VerdantGrid</span>
                <span
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                    metrics.overCap
                      ? "bg-amber-50 text-amber-800 border-amber-300"
                      : "bg-teal-50 text-teal-800 border-teal-200"
                  }`}
                >
                  {metrics.overCap ? "Import Cap Exceeded" : "Grid Nominal"}
                </span>
              </div>
              <p className="text-xs text-slate-500">Microgrid &amp; Renewable Dispatch Studio</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={runAutoBalance}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold transition-colors"
            >
              <Cpu className="h-3.5 w-3.5 text-teal-400" />
              Auto-Balance
            </button>
            <button
              onClick={handleReset}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-[#0F172A] text-xs font-medium"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          </div>
        </div>

        {/* Sub-nav */}
        <div className="bg-[#F4F6F5] border-t border-slate-200/80">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center gap-1 py-1.5 overflow-x-auto">
            {[
              { id: "dispatch", label: "Dispatch Console", icon: Sliders },
              { id: "feeders", label: "Feeders & Bus Control", icon: Sun },
              { id: "telemetry", label: "Event Log & Export", icon: Activity },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = view === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => {
                    setView(tab.id);
                    setMobileOpen(false);
                  }}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap ${
                    active
                      ? "bg-white text-[#0F172A] border border-slate-200 shadow-2xs"
                      : "text-slate-600 hover:text-[#0F172A]"
                  }`}
                >
                  <Icon className="h-4 w-4 text-[#0D9488]" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* KPI Cards */}
      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Active Generation</span>
              <Sun className="h-4 w-4 text-[#D97706]" />
            </div>
            <p className="text-2xl font-bold mt-2">{metrics.generationKw} kW</p>
            <p className="text-[11px] text-slate-500 mt-1">Solar + Wind + Storage</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Total Load Demand</span>
              <Activity className="h-4 w-4 text-[#0F172A]" />
            </div>
            <p className="text-2xl font-bold mt-2">{metrics.demandKw} kW</p>
            <p className="text-[11px] text-slate-500 mt-1">
              {metrics.renewableShare}% coverage ratio
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Utility Tie-Line</span>
              <ArrowUpRight className="h-4 w-4 text-[#0D9488]" />
            </div>
            <p className={`text-2xl font-bold mt-2 ${metrics.overCap ? "text-amber-600" : "text-teal-700"}`}>
              {metrics.gridImportKw > 0 ? `-${metrics.gridImportKw} kW` : `+${metrics.gridExportKw} kW`}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">Cap: {state.gridImportCapKw} kW import</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Battery SoC</span>
              <BatteryCharging className="h-4 w-4 text-teal-600" />
            </div>
            <p className="text-2xl font-bold mt-2">{state.batterySoc}%</p>
            <p className="text-[11px] text-slate-500 mt-1">~{metrics.carbonSavedKg} kg CO₂/hr offset</p>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {view === "dispatch" && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Live Bus Sliders */}
            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-5 space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold">Real-Time Feeder Dispatch</h2>
                  <p className="text-xs text-slate-500">
                    Adjust generation and load sliders to simulate peak-shaving and tie-line limits.
                  </p>
                </div>
                <ShieldCheck className="h-5 w-5 text-[#0D9488]" />
              </div>

              {metrics.overCap && (
                <div className="rounded-xl bg-amber-50 border border-amber-300 px-4 py-3 text-xs font-semibold text-amber-900 flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  Utility import ({metrics.gridImportKw} kW) exceeds cap ({state.gridImportCapKw} kW). Click Auto-Balance or raise generation.
                </div>
              )}

              <div className="space-y-4">
                {state.feeders.map((f) => {
                  const pct = Math.round((f.outputKw / (f.capacityKw || 1)) * 100);
                  return (
                    <div key={f.id} className="rounded-xl bg-[#F4F6F5] border border-slate-200 p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-mono text-xs font-bold text-slate-500 mr-2">{f.id}</span>
                          <span className="text-sm font-semibold">{f.name}</span>
                        </div>
                        <span className="text-xs font-mono font-semibold text-slate-700">
                          {f.outputKw} / {f.capacityKw} kW ({pct}%)
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={f.capacityKw}
                        disabled={f.status === "Offline"}
                        value={f.outputKw}
                        onChange={(e) => updateFeederOutput(f.id, e.target.value)}
                        className="w-full accent-[#0D9488] cursor-pointer disabled:opacity-40"
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Tie-Line Policy Panel */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-5 h-fit">
              <h3 className="text-base font-bold">Grid Tie-Line Policy</h3>
              <div>
                <div className="flex justify-between text-xs font-medium text-slate-600 mb-1.5">
                  <span>Max Utility Import Cap</span>
                  <span className="font-mono font-bold text-[#0F172A]">{state.gridImportCapKw} kW</span>
                </div>
                <input
                  type="range"
                  min={40}
                  max={350}
                  step={10}
                  value={state.gridImportCapKw}
                  onChange={(e) =>
                    setState((prev) => ({ ...prev, gridImportCapKw: Number(e.target.value) }))
                  }
                  className="w-full accent-[#D97706]"
                />
              </div>

              <div className="rounded-xl bg-[#0F172A] text-white p-4 space-y-2">
                <div className="text-xs uppercase tracking-wider text-teal-300 font-semibold">
                  Source Mix
                </div>
                <div className="w-full h-3 rounded-full bg-slate-800 overflow-hidden flex">
                  <div
                    className="bg-[#D97706] h-full transition-all"
                    style={{ width: `${Math.min(100, metrics.renewableShare)}%` }}
                  />
                </div>
                <p className="text-xs text-slate-300">
                  {metrics.renewableShare}% of active load is currently covered by local assets.
                </p>
              </div>
            </div>
          </div>
        )}

        {view === "feeders" && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {state.feeders.map((f) => (
              <div key={f.id} className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between space-y-4">
                <div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-bold text-slate-500">{f.id} · P{f.priority}</span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full font-semibold ${
                        f.status === "Offline"
                          ? "bg-slate-200 text-slate-700"
                          : f.status === "Critical"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-teal-100 text-teal-800"
                      }`}
                    >
                      {f.status}
                    </span>
                  </div>
                  <h3 className="text-base font-bold mt-2">{f.name}</h3>
                  <p className="text-xs text-slate-500 mt-1">
                    {f.type} · Rated {f.capacityKw} kW
                  </p>
                </div>
                <button
                  onClick={() => toggleFeederOnline(f.id)}
                  className={`w-full py-2 rounded-xl text-xs font-semibold border transition-colors ${
                    f.status === "Offline"
                      ? "bg-[#0D9488] text-white border-[#0D9488]"
                      : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  {f.status === "Offline" ? "Re-Synchronize Feeder" : "Isolate Feeder"}
                </button>
              </div>
            ))}
          </div>
        )}

        {view === "telemetry" && (
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold">Dispatch Event Log</h2>
                <p className="text-xs text-slate-500">Audit trail of bus isolations and auto-balance actions.</p>
              </div>
              <button
                onClick={handleExportTelemetry}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {state.logs.map((entry) => (
                <div key={entry.id} className="py-3 flex items-center justify-between gap-4 text-sm">
                  <div>
                    <span className="font-mono text-xs text-slate-400 mr-2">{entry.time}</span>
                    <span className="font-mono text-xs font-bold text-[#0D9488] mr-2">{entry.feeder}</span>
                    <span className="text-slate-800">{entry.event}</span>
                  </div>
                  <span className="text-[11px] uppercase font-semibold text-slate-500 shrink-0">
                    {entry.severity}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 bg-[#0F172A] text-white text-xs font-medium px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-teal-400" />
          {toast}
        </div>
      )}
    </div>
  );
}
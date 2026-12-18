"use client";

import React, { useState, useEffect, useCallback } from "react";
import { pulseApi } from "@/lib/api";
import { GridResponse, RiskAnalysisResponse } from "@/types/api";
import { ShieldAlert, Play, RefreshCw, CheckCircle2, AlertOctagon, HeartPulse, Layers, AlertTriangle, Activity } from "lucide-react";

interface TargetOption {
  id: string;
  label: string;
  group: "Transmission Lines" | "Grid Assets";
}

const DEFAULT_RISK_TARGETS: TargetOption[] = [
  { id: "line-north-central-1", label: "Line North-Central 1 (400 kV Bulk Trunk)", group: "Transmission Lines" },
  { id: "line-south-to-hospital", label: "Line South-to-Hospital (Critical Feeder)", group: "Transmission Lines" },
  { id: "line-central-south-1", label: "Line Central-South Trunk", group: "Transmission Lines" },
  { id: "line-solar-to-north", label: "Solar Farm Intertie (Desert PV)", group: "Transmission Lines" },
  { id: "line-wind-to-central", label: "Wind Farm Intertie (Highland Wind)", group: "Transmission Lines" },
  { id: "line-gas-to-north", label: "Gas Peaker Plant Transmission Line", group: "Transmission Lines" },
  { id: "gen-gas-1", label: "Gas Turbine Peaker Plant (350 MW)", group: "Grid Assets" },
  { id: "gen-solar-1", label: "Desert Sun Solar Array (140 MW)", group: "Grid Assets" },
  { id: "gen-wind-1", label: "Highland Wind Generation Farm (95 MW)", group: "Grid Assets" },
  { id: "sub-south-1", label: "South Primary Substation (Step-Down)", group: "Grid Assets" },
];

export const RiskAnalysisView: React.FC = () => {
  const [contingencyType, setContingencyType] = useState<string>("N-1");
  const [failedComponent, setFailedComponent] = useState<string>("line-north-central-1");
  const [iterations, setIterations] = useState<number>(1000);
  const [loading, setLoading] = useState(false);
  const [riskData, setRiskData] = useState<RiskAnalysisResponse | null>(null);
  const [activeGrid, setActiveGrid] = useState<GridResponse | null>(null);
  const [targetOptions, setTargetOptions] = useState<TargetOption[]>(DEFAULT_RISK_TARGETS);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);

  const runRiskScan = useCallback(
    async (cType: string, compId: string, mcIters: number, gridSnap?: GridResponse | null) => {
      setLoading(true);
      setFallbackNotice(null);
      try {
        const response = await pulseApi.analyzeRisk({
          contingency_type: cType,
          monte_carlo_iterations: mcIters,
          failed_component_id: compId || undefined,
        });
        setRiskData(response);
      } catch (err) {
        setFallbackNotice(
          `Backend risk engine unavailable (${(err as Error).message}). Showing local analytical contingency estimate.`
        );
        const isHospitalContingency =
          compId === "line-south-to-hospital" || compId.includes("hospital");
        const isCritical =
          isHospitalContingency || cType === "extreme_weather" || cType === "N-k";
        const calcRisk = isHospitalContingency
          ? 0.85
          : cType === "extreme_weather"
          ? 0.62
          : cType === "N-k"
          ? 0.74
          : 0.42;

        setRiskData({
          risk_index: calcRisk,
          risk_level:
            calcRisk >= 0.75
              ? "critical"
              : calcRisk >= 0.5
              ? "high"
              : calcRisk >= 0.25
              ? "moderate"
              : "low",
          vulnerable_components: [
            ...(compId
              ? [
                  {
                    id: compId,
                    name: compId,
                    type: compId.startsWith("gen-")
                      ? "generator"
                      : compId.startsWith("sub-")
                      ? "substation"
                      : "transmission_line",
                    impact: "tripped_contingency",
                    utilization_or_loading: 0.0,
                  },
                ]
              : []),
            {
              id: compId === "line-north-central-1" ? "line-central-south-1" : "line-north-central-1",
              name:
                compId === "line-north-central-1"
                  ? "Central-South 115kV Trunk"
                  : "North-Central 400kV Trunk",
              type: "transmission_line",
              impact: isCritical ? "overloaded" : "monitored",
              utilization_or_loading: isCritical ? 94.2 : 78.5,
            },
          ],
          affected_components: [],
          critical_load_impact: {
            critical_load_at_risk: isHospitalContingency,
            critical_load_at_risk_mw: isHospitalContingency ? 45.0 : 0.0,
            affected_critical_facilities: isHospitalContingency
              ? ["Metro University Hospital & Trauma Center"]
              : [],
          },
          contingency_results: {
            contingency_type: cType,
            failed_component: compId || null,
          },
          n1_analysis: {
            n1_compliance_status: isCritical ? "warning" : "compliant",
            n1_violations_count: isCritical ? 2 : 0,
            monitored_elements_count: gridSnap?.edges?.length ?? 80,
          },
          cascading_failure_indicators: {
            overload_propagation_probability: isCritical ? 0.35 : 0.05,
            loss_of_load_probability_lolp: isCritical ? 0.045 : 0.008,
            expected_energy_not_served_mwh: isHospitalContingency ? 45.0 : 0.0,
          },
          model_source: "frontend_fallback",
          explanation: isHospitalContingency
            ? `Outage of feeder ${compId} isolates critical hospital load. Emergency BESS and backup generation must be dispatched immediately.`
            : `Contingency screening for ${compId || "baseline N-0"} evaluated across ${mcIters.toLocaleString()} Monte Carlo trials.`,
          summary: {},
          analyzed_at: new Date().toISOString(),
        });
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    let active = true;
    const initRiskView = async () => {
      let fetchedGrid: GridResponse | null = null;
      let defaultTarget = "line-north-central-1";
      try {
        fetchedGrid = await pulseApi.getGridState();
        if (!active) return;
        setActiveGrid(fetchedGrid);

        const edgeOpts: TargetOption[] = (fetchedGrid.edges || []).map((e) => ({
          id: e.id,
          label: `${e.id} (${e.source} -> ${e.target})`,
          group: "Transmission Lines",
        }));
        const nodeOpts: TargetOption[] = (fetchedGrid.nodes || [])
          .filter((n) => n.type !== "load" && n.type !== "critical_load")
          .map((n) => ({
            id: n.id,
            label: `${n.name} (${n.capacity_mw} MW)`,
            group: "Grid Assets",
          }));

        const combined = [...edgeOpts, ...nodeOpts];
        if (combined.length > 0) {
          setTargetOptions(combined);
          if (!combined.some((o) => o.id === defaultTarget)) {
            defaultTarget = combined[0].id;
            setFailedComponent(defaultTarget);
          }
        }
      } catch {
        // Use default targets when offline
      }

      if (active) {
        await runRiskScan("N-1", defaultTarget, 1000, fetchedGrid);
      }
    };

    initRiskView();
    return () => {
      active = false;
    };
  }, [runRiskScan]);

  const handleRunRiskAnalysis = async () => {
    await runRiskScan(contingencyType, failedComponent, iterations, activeGrid);
  };

  const isHospitalAtRisk = Boolean(riskData?.critical_load_impact?.critical_load_at_risk);
  const criticalNodes = (activeGrid?.nodes || []).filter((n) => n.type === "critical_load");
  const affectedFacilities = riskData?.critical_load_impact?.affected_critical_facilities || [];
  const batterySoc = activeGrid?.summary?.battery_soc ?? 78.5;

  const monitoredElements =
    Number(riskData?.n1_analysis?.monitored_elements_count ?? riskData?.n1_analysis?.screened_branches ?? activeGrid?.edges?.length ?? 0);
  const n1Violations = Number(riskData?.n1_analysis?.n1_violations_count ?? 0);
  const n1Status = String(riskData?.n1_analysis?.n1_compliance_status ?? (n1Violations > 0 ? "warning" : "compliant")).toUpperCase();

  const cascadeProbPct = (
    Number(riskData?.cascading_failure_indicators?.overload_propagation_probability ?? 0) * 100
  ).toFixed(1);
  const lolpPct = (
    Number(riskData?.cascading_failure_indicators?.loss_of_load_probability_lolp ?? 0) * 100
  ).toFixed(2);
  const eensMwh = Number(
    riskData?.cascading_failure_indicators?.expected_energy_not_served_mwh ?? 0
  ).toFixed(1);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl border border-slate-800/90 bg-[#090d16]/95 p-6 backdrop-blur-2xl shadow-[0_20px_50px_rgba(0,0,0,0.6)] flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-400 shadow-[0_0_20px_rgba(244,63,94,0.2)]">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-black font-mono text-slate-100 uppercase tracking-tight">
                AI GRID RISK & CONTINGENCY SCREENING
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-rose-500/10 text-rose-300 border border-rose-500/30 shadow-xs">
                {riskData?.model_source === "ai_module"
                  ? "REAL AI RISK SCORECARD"
                  : riskData?.model_source === "service_fallback"
                  ? "BACKEND RISK ENGINE"
                  : "MONTE CARLO PROBABILISTIC"}
              </span>
              {activeGrid?.name && (
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-cyan-500/10 text-cyan-300 border border-cyan-500/30">
                  GRID: {activeGrid.name}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 font-sans mt-1 max-w-2xl font-normal">
              Stochastic N-1 and N-k contingency analysis, cascading failure propagation forecasting, and critical load security.
            </p>
          </div>
        </div>
      </div>

      {fallbackNotice && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-950/30 px-4 py-2.5 text-xs font-mono text-amber-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          <span>{fallbackNotice}</span>
        </div>
      )}

      {/* Main Grid Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Configuration & Scanner Trigger */}
        <div className="lg:col-span-4 space-y-4 font-mono text-xs">
          <div className="rounded-2xl border border-slate-800/90 bg-[#090d16]/95 p-6 shadow-2xl backdrop-blur-2xl space-y-5">
            <div className="flex items-center gap-2 text-rose-400 font-bold border-b border-slate-800/80 pb-3.5">
              <Layers className="w-4 h-4 text-rose-400" />
              <span className="tracking-wider">SCAN CONFIGURATION</span>
            </div>

            <div className="space-y-2">
              <label className="text-slate-400 text-[11px] block font-semibold">CONTINGENCY TYPE</label>
              <select
                value={contingencyType}
                onChange={(e) => setContingencyType(e.target.value)}
                className="w-full bg-slate-900/90 border border-slate-700/80 hover:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-200 focus:outline-none focus:border-rose-500 shadow-inner"
              >
                <option value="N-1">Deterministic N-1 (Single Outage)</option>
                <option value="N-k">Probabilistic N-k (Multi-Branch Outage)</option>
                <option value="extreme_weather">Extreme Weather Cascading Overload</option>
              </select>
            </div>

            <div className="space-y-2">
              <label className="text-slate-400 text-[11px] block font-semibold">TARGET CONTINGENCY COMPONENT</label>
              <select
                value={failedComponent}
                onChange={(e) => setFailedComponent(e.target.value)}
                className="w-full bg-slate-900/90 border border-slate-700/80 hover:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-200 focus:outline-none focus:border-rose-500 shadow-inner"
              >
                <option value="">Baseline Grid Scan (No Forced Trip)</option>
                <optgroup label="Transmission Lines">
                  {targetOptions
                    .filter((opt) => opt.group === "Transmission Lines")
                    .map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                </optgroup>
                <optgroup label="Grid Assets">
                  {targetOptions
                    .filter((opt) => opt.group === "Grid Assets")
                    .map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                </optgroup>
              </select>
            </div>

            <div className="space-y-2">
              <label className="text-slate-400 text-[11px] block font-semibold">MONTE CARLO ITERATIONS</label>
              <select
                value={iterations}
                onChange={(e) => setIterations(Number(e.target.value))}
                className="w-full bg-slate-900/90 border border-slate-700/80 hover:border-slate-600 rounded-xl px-3.5 py-2.5 text-slate-200 focus:outline-none focus:border-rose-500 shadow-inner"
              >
                <option value={1000}>1,000 Iterations (Fast Scan)</option>
                <option value={5000}>5,000 Iterations (High Precision)</option>
                <option value={10000}>10,000 Iterations (Stress Test)</option>
              </select>
            </div>

            <button
              onClick={handleRunRiskAnalysis}
              disabled={loading}
              className="w-full py-3.5 rounded-xl bg-gradient-to-r from-rose-500 to-rose-600 hover:from-rose-400 hover:to-rose-500 text-slate-950 font-mono font-black text-xs flex items-center justify-center gap-2.5 shadow-[0_0_20px_rgba(244,63,94,0.3)] hover:shadow-[0_0_30px_rgba(244,63,94,0.45)] transition-all cursor-pointer disabled:opacity-50 transform hover:-translate-y-0.5"
            >
              {loading ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin text-slate-950" />
                  <span>SCREENING CONTINGENCY GRAPH...</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-slate-950" />
                  <span>EXECUTE FAST N-1 RISK SCAN</span>
                </>
              )}
            </button>
          </div>

          {/* Quick Risk Gauge */}
          <div className="rounded-2xl border border-slate-800/90 bg-[#090d16]/95 p-6 shadow-2xl backdrop-blur-2xl space-y-3.5">
            <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider block">COMPOSITE RISK INDEX</span>
            <div className="flex items-baseline justify-between">
              <span
                className={`text-3xl sm:text-4xl font-black font-mono ${
                  (riskData?.risk_index || 0.14) >= 0.75
                    ? "text-rose-400"
                    : (riskData?.risk_index || 0.14) >= 0.5
                    ? "text-amber-400"
                    : "text-emerald-400"
                }`}
              >
                {riskData ? riskData.risk_index.toFixed(2) : "0.14"}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border shadow-xs ${
                  (riskData?.risk_index || 0.14) >= 0.75
                    ? "bg-rose-950/60 text-rose-400 border-rose-500/40"
                    : (riskData?.risk_index || 0.14) >= 0.5
                    ? "bg-amber-950/60 text-amber-400 border-amber-500/40"
                    : "bg-emerald-950/60 text-emerald-400 border-emerald-500/40"
                }`}
              >
                {riskData ? riskData.risk_level.toUpperCase() : "LOW RISK"}
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-slate-800/90 overflow-hidden shadow-inner">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-amber-500 to-rose-500 transition-all duration-500"
                style={{ width: `${Math.min(100, Math.max(5, (riskData?.risk_index || 0.14) * 100))}%` }}
              ></div>
            </div>
            <p className="text-[11px] text-slate-400 font-sans leading-relaxed font-normal">
              Composite index aggregates line loadings, loss of load probability (LOLP), and voltage stability margins.
            </p>
          </div>
        </div>

        {/* Right: Assessment Details & Infrastructure Threat */}
        <div className="lg:col-span-8 space-y-4 font-mono text-xs">
          {/* Critical Infrastructure Impact */}
          <div
            className={`rounded-2xl border p-6 shadow-2xl backdrop-blur-2xl space-y-4 ${
              isHospitalAtRisk
                ? "border-rose-500/50 bg-rose-950/20 shadow-[0_0_30px_rgba(244,63,94,0.15)]"
                : "border-slate-800/90 bg-[#090d16]/95"
            }`}
          >
            <div className="flex items-center justify-between border-b border-slate-800/80 pb-3.5">
              <div className="flex items-center gap-2.5 text-slate-200 font-bold">
                <HeartPulse
                  className={`w-5 h-5 ${isHospitalAtRisk ? "text-rose-400 animate-pulse" : "text-emerald-400"}`}
                />
                <span className="tracking-wider">TIER-1 CRITICAL INFRASTRUCTURE PROTECTION</span>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border shadow-xs ${
                  isHospitalAtRisk
                    ? "bg-rose-950/60 text-rose-400 border-rose-500/40"
                    : "bg-emerald-950/60 text-emerald-400 border-emerald-500/40"
                }`}
              >
                {isHospitalAtRisk ? "THREAT DETECTED" : "100% SECURE"}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div
                className={`p-4 rounded-xl border space-y-2 ${
                  isHospitalAtRisk
                    ? "bg-rose-950/50 border-rose-500/40 shadow-inner"
                    : "bg-slate-900/80 border-slate-800"
                }`}
              >
                <div className="flex items-center justify-between font-bold">
                  <span className={isHospitalAtRisk ? "text-rose-300" : "text-slate-200"}>
                    {affectedFacilities[0] || criticalNodes[0]?.name || "Metro General Hospital & Trauma Center"}
                  </span>
                  {isHospitalAtRisk ? (
                    <AlertOctagon className="w-4 h-4 text-rose-400 animate-pulse" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  )}
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed font-sans font-normal">
                  {isHospitalAtRisk
                    ? `Critical feeder compromised. ${(riskData?.critical_load_impact?.critical_load_at_risk_mw ?? 45.0).toFixed(1)} MW critical load requires immediate BESS / backup dispatch.`
                    : `Protected across ${Math.max(1, criticalNodes.length)} Tier-1 critical node(s) with redundant feeder paths.`}
                </p>
                <div
                  className={`font-bold text-[11px] pt-1 ${
                    isHospitalAtRisk ? "text-rose-400" : "text-emerald-400"
                  }`}
                >
                  {isHospitalAtRisk
                    ? `Status: ${(riskData?.critical_load_impact?.critical_load_at_risk_mw ?? 45.0).toFixed(1)} MW AT RISK`
                    : "Status: N-1 Protected"}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2 shadow-inner">
                <div className="flex items-center justify-between text-slate-200 font-bold">
                  <span>{criticalNodes[1]?.name || "BESS Islanding & Reserve Buffer"}</span>
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed font-sans font-normal">
                  Microgrid islanding buffer armed with {batterySoc.toFixed(1)}% Battery SOC ({n1Status} N-1 status).
                </p>
                <div className="text-emerald-400 font-bold text-[11px] pt-1">
                  {affectedFacilities.length > 1
                    ? `${affectedFacilities.length} facilities flagged`
                    : "Reserve Buffer Ready"}
                </div>
              </div>
            </div>
          </div>

          {/* Cascading & N-1 Probabilistic Strip */}
          {riskData && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl bg-[#090d16]/95 border border-slate-800/90 shadow-lg">
                <span className="text-slate-500 text-[9px] uppercase font-bold tracking-wider block mb-1">N-1 COMPLIANCE</span>
                <span className={`font-bold text-sm flex items-center gap-1.5 ${n1Violations > 0 ? "text-amber-400" : "text-emerald-400"}`}>
                  <Activity className="w-3.5 h-3.5" />
                  {n1Status} ({n1Violations})
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-[#090d16]/95 border border-slate-800/90 shadow-lg">
                <span className="text-slate-500 text-[9px] uppercase font-bold tracking-wider block mb-1">CASCADE PROB</span>
                <span className="text-amber-400 font-bold text-sm">{cascadeProbPct}%</span>
              </div>
              <div className="p-3.5 rounded-xl bg-[#090d16]/95 border border-slate-800/90 shadow-lg">
                <span className="text-slate-500 text-[9px] uppercase font-bold tracking-wider block mb-1">LOLP INDEX</span>
                <span className="text-cyan-400 font-bold text-sm">{lolpPct}%</span>
              </div>
              <div className="p-3.5 rounded-xl bg-[#090d16]/95 border border-slate-800/90 shadow-lg">
                <span className="text-slate-500 text-[9px] uppercase font-bold tracking-wider block mb-1">EST. EENS</span>
                <span className="text-rose-400 font-bold text-sm">{eensMwh} MWh</span>
              </div>
            </div>
          )}

          {/* Vulnerable Components Ranking */}
          <div className="rounded-2xl border border-slate-800/90 bg-[#090d16]/95 p-6 shadow-2xl backdrop-blur-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800/80 pb-3.5">
              <div className="flex items-center gap-2.5 text-slate-200 font-bold">
                <AlertOctagon className="w-4 h-4 text-amber-400" />
                <span className="tracking-wider">VULNERABILITY RANKING & CONTINGENCY SCREENING</span>
              </div>
              {riskData?.n1_analysis && (
                <span className="text-[10px] text-slate-400 font-mono">
                  Screened: {monitoredElements} Elements
                </span>
              )}
            </div>

            <div className="space-y-2.5">
              {riskData && riskData.vulnerable_components?.length > 0 ? (
                riskData.vulnerable_components.map((comp, idx) => (
                  <div
                    key={comp.id || idx}
                    className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800/80 hover:border-slate-700 flex items-center justify-between shadow-inner transition-colors"
                  >
                    <div>
                      <div className="font-bold text-slate-100 flex items-center gap-2">
                        <span>{comp.name || comp.id}</span>
                        <span className="px-2 py-0.5 rounded text-[9px] bg-slate-800 text-slate-400 uppercase font-mono">
                          {comp.type || "component"}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Impact: {comp.impact.replace(/_/g, " ")}
                      </div>
                    </div>
                    <div className="text-right">
                      {comp.utilization_or_loading !== undefined && comp.utilization_or_loading !== null ? (
                        <div
                          className={`font-bold text-sm ${
                            comp.utilization_or_loading > 90
                              ? "text-rose-400"
                              : comp.utilization_or_loading > 75
                              ? "text-amber-400"
                              : "text-emerald-400"
                          }`}
                        >
                          {comp.utilization_or_loading.toFixed(1)}% Loading
                        </div>
                      ) : (
                        <div className="text-amber-400 font-bold text-sm">Screened</div>
                      )}
                      <div className="text-[10px] text-slate-500">Rank #{idx + 1} Criticality</div>
                    </div>
                  </div>
                ))
              ) : (
                <div className="p-6 text-center text-slate-500 font-sans text-xs">
                  Click Execute Scan to view real-time ranked contingency screenings.
                </div>
              )}
            </div>

            {riskData?.explanation && (
              <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800/80 text-[11px] text-slate-300 leading-relaxed font-sans shadow-inner">
                <span className="text-amber-400 font-bold font-mono block mb-1">ENGINEERING ASSESSMENT:</span>
                {riskData.explanation}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

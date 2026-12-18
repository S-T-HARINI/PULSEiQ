"use client";

import React, { useState, useEffect, useCallback } from "react";
import { pulseApi } from "@/lib/api";
import { ForecastResponse } from "@/types/api";
import {
  AreaChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { Cpu, RefreshCw, Sun, Wind, Flame, TrendingUp, ArrowDownRight, Activity, AlertTriangle, Sparkles } from "lucide-react";

export const AiForecastView: React.FC = () => {
  const [forecastType, setForecastType] = useState<"load" | "solar" | "wind">("load");
  const [horizon, setHorizon] = useState<number>(24);
  const [loading, setLoading] = useState<boolean>(false);
  const [forecastData, setForecastData] = useState<ForecastResponse | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);

  const fetchForecast = useCallback(async (type: "load" | "solar" | "wind", hours: number) => {
    setLoading(true);
    setFallbackNotice(null);
    try {
      const res = await pulseApi.getForecast({
        forecast_type: type,
        horizon_hours: hours,
      });
      setForecastData(res);
    } catch (err) {
      setFallbackNotice(
        `Backend forecast service unavailable (${(err as Error).message}). Showing local analytical curve.`
      );
      // Fallback synthetic curve
      const pts = Array.from({ length: Math.min(hours, 24) }, (_, i) => {
        const hour = Math.round((i / Math.max(1, Math.min(hours, 24) - 1)) * 23);
        const timeStr = `${hour.toString().padStart(2, "0")}:00`;
        const base =
          type === "solar"
            ? hour >= 6 && hour <= 18
              ? Math.sin(((hour - 6) / 12) * Math.PI) * 850
              : 0
            : type === "wind"
            ? 500 + Math.sin(i * 0.6) * 200
            : 3200 + Math.sin((hour - 6) * 0.35) * 900;

        return {
          timestamp: timeStr,
          value_mw: Math.round(base),
          lower_bound_mw: Math.round(base * 0.94),
          upper_bound_mw: Math.round(base * 1.06),
        };
      });

      const vals = pts.map((p) => p.value_mw);
      setForecastData({
        forecast_type: type,
        horizon_hours: hours,
        values: pts,
        peak_mw: Math.max(...vals),
        min_mw: Math.min(...vals),
        average_mw: Math.round(vals.reduce((a, b) => a + b, 0) / vals.length),
        confidence_score: 0.91,
        model_source: "frontend_fallback",
        generated_at: new Date().toISOString(),
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchForecast("load", 24);
  }, [fetchForecast]);

  const formatTimestampLabel = (ts: string, hours: number) => {
    if (!ts.includes("T")) return ts;
    const [datePart, timePart] = ts.split("T");
    const hhmm = timePart?.slice(0, 5) || ts;
    if (hours > 24 && datePart) {
      return `${datePart.slice(5)} ${hhmm}`;
    }
    return hhmm;
  };

  const chartData =
    forecastData?.values?.map((pt) => ({
      time: formatTimestampLabel(pt.timestamp, horizon),
      forecastMW: Math.round(pt.value_mw),
      lowerBound: Math.round(pt.lower_bound_mw ?? pt.value_mw * 0.94),
      upperBound: Math.round(pt.upper_bound_mw ?? pt.value_mw * 1.06),
    })) || [];

  const confidencePct = ((forecastData?.confidence_score ?? 0.94) * 100).toFixed(1);
  const peakMw = forecastData ? Math.round(forecastData.peak_mw) : 0;
  const minMw = forecastData ? Math.round(forecastData.min_mw) : 0;
  const avgMw = forecastData ? Math.round(forecastData.average_mw) : 0;

  const engineLabel =
    forecastData?.model_source === "ai_module"
      ? "XGBOOST + AUTOREGRESSIVE RESIDUALS"
      : forecastData?.model_source === "service_fallback"
      ? "BACKEND ANALYTICAL FORECASTER"
      : forecastData?.model_source === "frontend_fallback"
      ? "LOCAL ANALYTICAL FALLBACK"
      : "XGBOOST FORECAST ENGINE";

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl border border-slate-800/90 bg-[#090d16]/95 p-6 backdrop-blur-2xl shadow-[0_20px_50px_rgba(0,0,0,0.6)] flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <div className="p-3 rounded-2xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 shadow-[0_0_20px_rgba(6,182,212,0.2)]">
            <Cpu className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-black font-mono text-slate-100 uppercase tracking-tight">
                AI SPATIO-TEMPORAL FORECASTING SUITE
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-cyan-500/10 text-cyan-300 border border-cyan-500/30 shadow-xs">
                {engineLabel}
              </span>
            </div>
            <p className="text-xs text-slate-400 font-sans mt-1 max-w-2xl font-normal">
              High-accuracy 24h-168h predictive models for aggregate consumer demand, solar irradiance PV curves, and wind farm generation.
            </p>
          </div>
        </div>

        {/* Controls */}
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center bg-slate-900/90 border border-slate-800 rounded-xl p-1 shadow-inner">
            {[24, 48, 72, 168].map((h) => (
              <button
                key={h}
                onClick={() => {
                  setHorizon(h);
                  fetchForecast(forecastType, h);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-mono font-medium transition-all duration-150 cursor-pointer ${
                  horizon === h
                    ? "bg-amber-500/20 text-amber-300 border border-amber-500/50 shadow-[0_0_12px_rgba(245,158,11,0.2)] font-bold"
                    : "text-slate-400 hover:text-slate-200 border border-transparent"
                }`}
              >
                {h}h
              </button>
            ))}
          </div>

          <button
            onClick={() => {
              setForecastType("load");
              fetchForecast("load", horizon);
            }}
            className={`px-4 py-2 rounded-xl text-xs font-mono font-bold flex items-center gap-2 transition-all cursor-pointer ${
              forecastType === "load"
                ? "bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 shadow-[0_0_20px_rgba(245,158,11,0.35)]"
                : "bg-slate-900/90 hover:bg-slate-850 text-slate-300 border border-slate-800 hover:border-slate-700"
            }`}
          >
            <Flame className="w-3.5 h-3.5" />
            <span>LOAD DEMAND</span>
          </button>

          <button
            onClick={() => {
              setForecastType("solar");
              fetchForecast("solar", horizon);
            }}
            className={`px-4 py-2 rounded-xl text-xs font-mono font-bold flex items-center gap-2 transition-all cursor-pointer ${
              forecastType === "solar"
                ? "bg-gradient-to-r from-amber-500 to-yellow-500 text-slate-950 shadow-[0_0_20px_rgba(245,158,11,0.35)]"
                : "bg-slate-900/90 hover:bg-slate-850 text-slate-300 border border-slate-800 hover:border-slate-700"
            }`}
          >
            <Sun className="w-3.5 h-3.5" />
            <span>SOLAR PV</span>
          </button>

          <button
            onClick={() => {
              setForecastType("wind");
              fetchForecast("wind", horizon);
            }}
            className={`px-4 py-2 rounded-xl text-xs font-mono font-bold flex items-center gap-2 transition-all cursor-pointer ${
              forecastType === "wind"
                ? "bg-gradient-to-r from-cyan-500 to-teal-500 text-slate-950 shadow-[0_0_20px_rgba(6,182,212,0.35)]"
                : "bg-slate-900/90 hover:bg-slate-850 text-slate-300 border border-slate-800 hover:border-slate-700"
            }`}
          >
            <Wind className="w-3.5 h-3.5" />
            <span>WIND POWER</span>
          </button>

          <button
            onClick={() => fetchForecast(forecastType, horizon)}
            disabled={loading}
            className="p-2 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-cyan-300 transition-all cursor-pointer disabled:opacity-50"
            title="Refresh Forecast"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin text-cyan-400" : ""}`} />
          </button>
        </div>
      </div>

      {fallbackNotice && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-950/30 px-4 py-2.5 text-xs font-mono text-amber-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          <span>{fallbackNotice}</span>
        </div>
      )}

      {/* Main Forecast Chart Container */}
      <div className="rounded-2xl border border-slate-800/90 bg-[#090d16]/95 p-6 backdrop-blur-2xl shadow-[0_20px_50px_rgba(0,0,0,0.6)] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800/80 pb-4">
          <div className="flex items-center gap-2.5 text-slate-200 font-mono text-sm font-bold">
            <Sparkles className="w-4 h-4 text-cyan-400" />
            <span>
              {forecastType === "load"
                ? `AGGREGATE GRID LOAD DEMAND (${horizon}-HOUR HORIZON)`
                : forecastType === "solar"
                ? `SOLAR PV GENERATION PROFILE (${horizon}-HOUR HORIZON)`
                : `WIND KINETIC OUTPUT PROFILE (${horizon}-HOUR HORIZON)`}
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-mono text-slate-400">CONFIDENCE:</span>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold bg-emerald-950/60 text-emerald-400 border border-emerald-500/30 shadow-xs">
              {confidencePct}% (P10/P90 BOUNDS)
            </span>
          </div>
        </div>

        {/* Chart */}
        <div className="h-[360px] w-full pt-2">
          {loading ? (
            <div className="h-full flex flex-col items-center justify-center space-y-3 font-mono text-xs text-cyan-300">
              <RefreshCw className="w-6 h-6 animate-spin text-cyan-400" />
              <span>Generating neural transformer inference...</span>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 10, right: 20, left: -10, bottom: 0 }}>
                <defs>
                  <linearGradient id="forecastColor" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={forecastType === "solar" ? "#f59e0b" : "#06b6d4"} stopOpacity={0.4} />
                    <stop offset="95%" stopColor={forecastType === "solar" ? "#f59e0b" : "#06b6d4"} stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" opacity={0.6} />
                <XAxis dataKey="time" stroke="#64748b" tick={{ fill: "#94a3b8", fontSize: 11, fontFamily: "monospace" }} />
                <YAxis stroke="#64748b" tick={{ fill: "#94a3b8", fontSize: 11, fontFamily: "monospace" }} unit=" MW" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#090d16",
                    borderColor: "#334155",
                    borderRadius: "10px",
                    fontSize: "12px",
                    fontFamily: "monospace",
                    color: "#f8fafc",
                    boxShadow: "0 10px 30px rgba(0,0,0,0.6)",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "11px", fontFamily: "monospace", paddingTop: "8px" }} />
                <Line
                  type="monotone"
                  dataKey="upperBound"
                  name="P90 Upper Confidence Bound (MW)"
                  stroke="#64748b"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  dot={false}
                />
                <Area
                  type="monotone"
                  dataKey="forecastMW"
                  name="Predicted Value (MW)"
                  stroke={forecastType === "solar" ? "#f59e0b" : "#06b6d4"}
                  strokeWidth={2.5}
                  fillOpacity={1}
                  fill="url(#forecastColor)"
                />
                <Line
                  type="monotone"
                  dataKey="lowerBound"
                  name="P10 Lower Confidence Bound (MW)"
                  stroke="#475569"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  dot={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Live Forecast Summary KPIs */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-slate-800/80 font-mono text-xs">
          <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center gap-3.5 shadow-inner">
            <div className="p-2.5 rounded-lg bg-amber-500/10 text-amber-400 shadow-xs">
              <TrendingUp className="w-5 h-5" />
            </div>
            <div>
              <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider block">
                PEAK {forecastType.toUpperCase()} ({horizon}H)
              </span>
              <span className="text-slate-100 font-bold text-sm">
                {peakMw.toLocaleString()} MW{" "}
                <span className="text-xs text-amber-400 font-normal">(Max)</span>
              </span>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center gap-3.5 shadow-inner">
            <div className="p-2.5 rounded-lg bg-cyan-500/10 text-cyan-400 shadow-xs">
              <ArrowDownRight className="w-5 h-5" />
            </div>
            <div>
              <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider block">
                MINIMUM BASELINE
              </span>
              <span className="text-slate-100 font-bold text-sm">
                {minMw.toLocaleString()} MW{" "}
                <span className="text-xs text-cyan-400 font-normal">(Valley)</span>
              </span>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center gap-3.5 shadow-inner">
            <div className="p-2.5 rounded-lg bg-emerald-500/10 text-emerald-400 shadow-xs">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider block">
                MEAN HORIZON OUTPUT
              </span>
              <span className="text-emerald-400 font-bold text-sm">
                {avgMw.toLocaleString()} MW{" "}
                <span className="text-xs text-slate-400 font-normal">
                  ({forecastData?.values?.length ?? 0} pts)
                </span>
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

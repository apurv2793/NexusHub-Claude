import React, { useEffect, useRef, useState } from 'react';
import * as d3 from 'd3';
import { Workflow } from '../types/index.ts';
import { X, BarChart3, TrendingUp, Cpu, Clock, Layers, Sparkles } from 'lucide-react';

interface AnalyticsModalProps {
  isOpen: boolean;
  onClose: () => void;
  workflow: Workflow;
}

export const AnalyticsModal: React.FC<AnalyticsModalProps> = ({
  isOpen,
  onClose,
  workflow,
}) => {
  const [activeMetric, setActiveMetric] = useState<'consensus' | 'tokens' | 'latency'>('consensus');
  
  const consensusSvgRef = useRef<SVGSVGElement | null>(null);
  const tokenSvgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (!isOpen || !workflow) return;

    // Render D3 charts on mount / update
    renderConsensusChart();
    renderTokenUsageChart();
  }, [isOpen, workflow, activeMetric]);

  if (!isOpen) return null;

  const rounds = workflow.rounds || [];
  const allTurns = rounds.flatMap((r) => r.turns || []);
  const agents = workflow.agents || [];

  // Compute aggregate metrics
  const totalTokens = allTurns.reduce((acc, t) => acc + (t.tokenCount || 300), 0);
  const avgLatency =
    allTurns.length > 0
      ? Math.round(allTurns.reduce((acc, t) => acc + (t.executionTimeMs || 0), 0) / allTurns.length)
      : 0;
  const currentConsensus =
    workflow.consensusReport?.finalScore ??
    (rounds.length > 0 ? rounds[rounds.length - 1].roundConsensusScore : 0);

  // 1. D3 Consensus Score Over Time (Rounds & Turns Progression)
  const renderConsensusChart = () => {
    if (!consensusSvgRef.current) return;
    const svg = d3.select(consensusSvgRef.current);
    svg.selectAll('*').remove();

    const width = 580;
    const height = 240;
    const margin = { top: 25, right: 35, bottom: 40, left: 45 };
    const innerWidth = width - margin.left - margin.right;
    const innerHeight = height - margin.top - margin.bottom;

    // Data points: Start from baseline 30%, then each round score, ending with final consensus
    interface ConsensusPoint {
      step: number;
      label: string;
      score: number;
      focus: string;
    }

    const data: ConsensusPoint[] = [
      { step: 0, label: 'Start', score: 35, focus: 'Initial Thesis Divergence' },
    ];

    rounds.forEach((r) => {
      data.push({
        step: r.roundNumber,
        label: `Round ${r.roundNumber}`,
        score: r.roundConsensusScore,
        focus: r.focusTopic || `Round ${r.roundNumber}`,
      });
    });

    if (workflow.consensusReport && data[data.length - 1].score !== workflow.consensusReport.finalScore) {
      data.push({
        step: data.length,
        label: 'Ratified',
        score: workflow.consensusReport.finalScore,
        focus: 'Final Consensus',
      });
    }

    const g = svg
      .attr('viewBox', `0 0 ${width} ${height}`)
      .append('g')
      .attr('transform', `translate(${margin.left},${margin.top})`);

    // Scales
    const xScale = d3
      .scalePoint<string>()
      .domain(data.map((d) => d.label))
      .range([0, innerWidth])
      .padding(0.2);

    const yScale = d3
      .scaleLinear()
      .domain([0, 100])
      .range([innerHeight, 0]);

    // Grid lines
    g.append('g')
      .attr('class', 'grid')
      .call(
        d3
          .axisLeft(yScale)
          .tickSize(-innerWidth)
          .tickFormat(() => '')
      )
      .selectAll('line')
      .attr('stroke', '#1e293b')
      .attr('stroke-dasharray', '3 3');

    // Axes
    const xAxis = d3.axisBottom(xScale);
    const yAxis = d3.axisLeft(yScale).ticks(5).tickFormat((d) => `${d}%`);

    g.append('g')
      .attr('transform', `translate(0,${innerHeight})`)
      .call(xAxis)
      .selectAll('text')
      .attr('fill', '#94a3b8')
      .attr('font-size', '11px')
      .attr('font-family', 'ui-monospace, monospace');

    g.append('g')
      .call(yAxis)
      .selectAll('text')
      .attr('fill', '#94a3b8')
      .attr('font-size', '11px')
      .attr('font-family', 'ui-monospace, monospace');

    // Remove domain lines for cleaner aesthetic
    g.selectAll('.domain').attr('stroke', '#334155');

    // Target threshold line
    const thresholdY = yScale(workflow.consensusThreshold || 80);
    g.append('line')
      .attr('x1', 0)
      .attr('x2', innerWidth)
      .attr('y1', thresholdY)
      .attr('y2', thresholdY)
      .attr('stroke', '#10b981')
      .attr('stroke-dasharray', '4 4')
      .attr('stroke-width', 1.5);

    g.append('text')
      .attr('x', innerWidth - 5)
      .attr('y', thresholdY - 6)
      .attr('text-anchor', 'end')
      .attr('fill', '#10b981')
      .attr('font-size', '10px')
      .attr('font-family', 'ui-monospace, monospace')
      .text(`Consensus Threshold: ${workflow.consensusThreshold || 80}%`);

    // Line generator with smooth curve
    const lineGenerator = d3
      .line<ConsensusPoint>()
      .x((d) => xScale(d.label) || 0)
      .y((d) => yScale(d.score))
      .curve(d3.curveMonotoneX);

    // Area under line
    const areaGenerator = d3
      .area<ConsensusPoint>()
      .x((d) => xScale(d.label) || 0)
      .y0(innerHeight)
      .y1((d) => yScale(d.score))
      .curve(d3.curveMonotoneX);

    // Gradient for area
    const defs = svg.append('defs');
    const gradient = defs
      .append('linearGradient')
      .attr('id', 'consensus-area-grad')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%');

    gradient
      .append('stop')
      .attr('offset', '0%')
      .attr('stop-color', '#6366f1')
      .attr('stop-opacity', 0.4);

    gradient
      .append('stop')
      .attr('offset', '100%')
      .attr('stop-color', '#6366f1')
      .attr('stop-opacity', 0.0);

    g.append('path')
      .datum(data)
      .attr('fill', 'url(#consensus-area-grad)')
      .attr('d', areaGenerator);

    // Draw path
    g.append('path')
      .datum(data)
      .attr('fill', 'none')
      .attr('stroke', '#818cf8')
      .attr('stroke-width', 3)
      .attr('d', lineGenerator);

    // Draw node circles
    g.selectAll('.node')
      .data(data)
      .enter()
      .append('circle')
      .attr('cx', (d) => xScale(d.label) || 0)
      .attr('cy', (d) => yScale(d.score))
      .attr('r', 5)
      .attr('fill', (d) => (d.score >= (workflow.consensusThreshold || 80) ? '#10b981' : '#6366f1'))
      .attr('stroke', '#030712')
      .attr('stroke-width', 2);

    // Score label on points
    g.selectAll('.score-label')
      .data(data)
      .enter()
      .append('text')
      .attr('x', (d) => xScale(d.label) || 0)
      .attr('y', (d) => yScale(d.score) - 10)
      .attr('text-anchor', 'middle')
      .attr('fill', '#f1f5f9')
      .attr('font-size', '11px')
      .attr('font-weight', 'bold')
      .attr('font-family', 'ui-monospace, monospace')
      .text((d) => `${d.score}%`);
  };

  // 2. D3 Token Usage Per Agent (Bar Chart)
  const renderTokenUsageChart = () => {
    if (!tokenSvgRef.current) return;
    const svg = d3.select(tokenSvgRef.current);
    svg.selectAll('*').remove();

    const width = 580;
    const height = 240;
    const margin = { top: 25, right: 35, bottom: 45, left: 110 };
    const innerWidth = width - margin.left - margin.right;
    const innerHeight = height - margin.top - margin.bottom;

    // Aggregate tokens per agent
    const agentData = agents.map((agent) => {
      const agentTurns = allTurns.filter((t) => t.agentId === agent.id);
      const tokens = agentTurns.reduce((acc, t) => acc + (t.tokenCount || 340), 0);
      const turnsCount = agentTurns.length;
      return {
        id: agent.id,
        name: agent.name.split(' ')[0] + ' ' + (agent.name.split(' ')[1] || ''),
        role: agent.role,
        tokens,
        turnsCount,
        color: agent.avatarColor || '#6366f1',
      };
    });

    const g = svg
      .attr('viewBox', `0 0 ${width} ${height}`)
      .append('g')
      .attr('transform', `translate(${margin.left},${margin.top})`);

    const yScale = d3
      .scaleBand()
      .domain(agentData.map((d) => d.name))
      .range([0, innerHeight])
      .padding(0.3);

    const maxTokens = d3.max(agentData, (d) => d.tokens) || 500;
    const xScale = d3
      .scaleLinear()
      .domain([0, maxTokens * 1.2])
      .range([0, innerWidth]);

    // Grid lines vertical
    g.append('g')
      .attr('class', 'grid')
      .call(
        d3
          .axisBottom(xScale)
          .tickSize(-innerHeight)
          .tickFormat(() => '')
      )
      .attr('transform', `translate(0,${innerHeight})`)
      .selectAll('line')
      .attr('stroke', '#1e293b')
      .attr('stroke-dasharray', '3 3');

    // Axes
    const xAxis = d3.axisBottom(xScale).ticks(5).tickFormat((d) => `${d} tok`);
    const yAxis = d3.axisLeft(yScale);

    g.append('g')
      .attr('transform', `translate(0,${innerHeight})`)
      .call(xAxis)
      .selectAll('text')
      .attr('fill', '#94a3b8')
      .attr('font-size', '10px')
      .attr('font-family', 'ui-monospace, monospace');

    g.append('g')
      .call(yAxis)
      .selectAll('text')
      .attr('fill', '#cbd5e1')
      .attr('font-size', '11px')
      .attr('font-weight', '500');

    g.selectAll('.domain').attr('stroke', '#334155');

    // Draw horizontal bars
    g.selectAll('.bar')
      .data(agentData)
      .enter()
      .append('rect')
      .attr('y', (d) => yScale(d.name) || 0)
      .attr('x', 0)
      .attr('height', yScale.bandwidth())
      .attr('width', (d) => xScale(d.tokens))
      .attr('rx', 4)
      .attr('fill', (d) => d.color)
      .attr('opacity', 0.85);

    // Value label at end of bars
    g.selectAll('.bar-label')
      .data(agentData)
      .enter()
      .append('text')
      .attr('x', (d) => xScale(d.tokens) + 8)
      .attr('y', (d) => (yScale(d.name) || 0) + yScale.bandwidth() / 2 + 4)
      .attr('fill', '#f1f5f9')
      .attr('font-size', '11px')
      .attr('font-family', 'ui-monospace, monospace')
      .attr('font-weight', 'bold')
      .text((d) => `${d.tokens.toLocaleString()} tokens (${d.turnsCount} turns)`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-3xl rounded-xl border border-slate-800 bg-slate-900 p-6 shadow-2xl space-y-6 my-8">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600/20 text-indigo-400 border border-indigo-500/30">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">
                Dialectic Analytics & Model Telemetry
              </h2>
              <p className="text-xs text-slate-400 font-mono">
                Workflow: {workflow.title}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Top Summary Metrics Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 bg-slate-950/80 border border-slate-800 rounded-lg space-y-1">
            <span className="text-slate-400 font-mono text-[11px]">Consensus Score</span>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-bold font-mono text-emerald-400 tabular-nums">
                {currentConsensus}%
              </span>
              <span className="text-slate-500 text-[10px]">
                / {workflow.consensusThreshold}% goal
              </span>
            </div>
          </div>

          <div className="p-3 bg-slate-950/80 border border-slate-800 rounded-lg space-y-1">
            <span className="text-slate-400 font-mono text-[11px]">Total Tokens</span>
            <div className="text-2xl font-bold font-mono text-indigo-400 tabular-nums">
              {totalTokens.toLocaleString()}
            </div>
          </div>

          <div className="p-3 bg-slate-950/80 border border-slate-800 rounded-lg space-y-1">
            <span className="text-slate-400 font-mono text-[11px]">Total Dialectic Turns</span>
            <div className="text-2xl font-bold font-mono text-slate-200 tabular-nums">
              {allTurns.length}
            </div>
          </div>

          <div className="p-3 bg-slate-950/80 border border-slate-800 rounded-lg space-y-1">
            <span className="text-slate-400 font-mono text-[11px]">Avg Latency / Turn</span>
            <div className="text-2xl font-bold font-mono text-amber-400 tabular-nums">
              {avgLatency}ms
            </div>
          </div>
        </div>

        {/* Chart View Selection Tabs */}
        <div className="flex items-center gap-2 border-b border-slate-800 pb-2 text-xs">
          <button
            onClick={() => setActiveMetric('consensus')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition-colors ${
              activeMetric === 'consensus'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-400 hover:text-slate-200 bg-slate-950 border border-slate-800'
            }`}
          >
            <TrendingUp className="h-3.5 w-3.5" />
            <span>Consensus Convergence (D3)</span>
          </button>

          <button
            onClick={() => setActiveMetric('tokens')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition-colors ${
              activeMetric === 'tokens'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-400 hover:text-slate-200 bg-slate-950 border border-slate-800'
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            <span>Token Usage per Agent (D3)</span>
          </button>
        </div>

        {/* D3 Chart 1: Consensus Convergence Over Time */}
        <div className={activeMetric === 'consensus' ? 'block space-y-2' : 'hidden'}>
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-semibold text-slate-300">
              Convergence Curve Across Dialectic Rounds
            </span>
            <span className="font-mono text-[11px] text-slate-500">
              Interactive D3 Vector Visualization
            </span>
          </div>

          <div className="p-4 bg-slate-950 rounded-xl border border-slate-800 flex items-center justify-center">
            <svg
              ref={consensusSvgRef}
              className="w-full h-auto max-h-64"
            />
          </div>
          <p className="text-[11px] text-slate-400 font-sans leading-relaxed">
            Measures structural agreement across active agents. As claims are tested with counter-evidence and concessions are made, convergence climbs toward the binding threshold ({workflow.consensusThreshold}%).
          </p>
        </div>

        {/* D3 Chart 2: Token Consumption per Agent */}
        <div className={activeMetric === 'tokens' ? 'block space-y-2' : 'hidden'}>
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-semibold text-slate-300">
              Token Expenditure Breakdown per Model Agent
            </span>
            <span className="font-mono text-[11px] text-slate-500">
              D3 Horizontal Distribution
            </span>
          </div>

          <div className="p-4 bg-slate-950 rounded-xl border border-slate-800 flex items-center justify-center">
            <svg
              ref={tokenSvgRef}
              className="w-full h-auto max-h-64"
            />
          </div>
          <p className="text-[11px] text-slate-400 font-sans leading-relaxed">
            Tracks compute density per autonomous persona to help balance temperature, model context sizes, and local inference hardware allocation.
          </p>
        </div>

        {/* Inter-Agent Handoff Telemetry */}
        <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-3.5 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-indigo-400 font-mono">
              Agent Argumentation & Turn Summary
            </span>
            <span className="text-slate-500 font-mono text-[11px]">
              {rounds.length} Rounds Executed
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {agents.map((agent) => {
              const agentTurns = allTurns.filter((t) => t.agentId === agent.id);
              const totalAgentTokens = agentTurns.reduce((acc, t) => acc + (t.tokenCount || 340), 0);
              return (
                <div
                  key={agent.id}
                  className="p-2.5 rounded bg-slate-900 border border-slate-800/80 space-y-1 text-xs"
                >
                  <div className="flex items-center gap-1.5 font-semibold text-slate-200">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: agent.avatarColor || '#6366f1' }}
                    />
                    <span className="truncate">{agent.name}</span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Role: <span className="text-slate-300">{agent.role}</span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-500">
                    {agentTurns.length} turns · {totalAgentTokens.toLocaleString()} tokens
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-slate-800 pt-4">
          <button
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-800 rounded-lg hover:bg-slate-700 transition-colors"
          >
            Close Analytics
          </button>
        </div>
      </div>
    </div>
  );
};

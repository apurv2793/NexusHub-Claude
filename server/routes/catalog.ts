import type { Express, Request, Response } from '../http.ts';
import { state } from '../state.ts';

/**
 * Model & Hardware Repository.
 *
 * Combines the REAL fleet state (Tailscale nodes + their hosted models) with a
 * curated catalog of candidate models that could be pulled onto the fleet.
 *
 * Honesty contract:
 *  - approxSizeMb values are approximate reference figures for typical default
 *    quantizations published by Ollama — they are labeled as such, not measured.
 *  - Fit verdicts are computed only for nodes whose capacity we can actually
 *    measure. Remote Linux nodes (e.g. 419c) report capacity as unknown rather
 *    than inventing numbers.
 */

interface CatalogEntry {
  tag: string; // ollama pull tag
  family: string;
  paramsB: number;
  quant: string;
  approxSizeMb: number; // approximate download/VRAM footprint of default quant
  strengths: string[];
  kind: 'chat' | 'embedding' | 'reasoning' | 'code';
}

// Approximate reference catalog (Ollama default quants, Q4_K_M class).
const CATALOG: CatalogEntry[] = [
  { tag: 'qwen3:8b', family: 'Qwen3', paramsB: 8, quant: 'Q4_K_M', approxSizeMb: 5200, strengths: ['fast iteration', 'low latency debates'], kind: 'chat' },
  { tag: 'qwen3:14b', family: 'Qwen3', paramsB: 14, quant: 'Q4_K_M', approxSizeMb: 9300, strengths: ['balanced quality/speed', 'multilingual'], kind: 'chat' },
  { tag: 'qwen3:32b', family: 'Qwen3', paramsB: 32, quant: 'Q4_K_M', approxSizeMb: 20000, strengths: ['strong reasoning', 'debate anchor'], kind: 'reasoning' },
  { tag: 'gemma3:12b', family: 'Gemma3', paramsB: 12, quant: 'Q4_K_M', approxSizeMb: 8100, strengths: ['concise synthesis', 'low drift'], kind: 'chat' },
  { tag: 'gemma3:27b', family: 'Gemma3', paramsB: 27, quant: 'Q4_K_M', approxSizeMb: 17000, strengths: ['nuanced critique', 'long context'], kind: 'chat' },
  { tag: 'deepseek-r1:14b', family: 'DeepSeek R1', paramsB: 14, quant: 'Q4_K_M', approxSizeMb: 9000, strengths: ['chain-of-thought', 'adversarial probing'], kind: 'reasoning' },
  { tag: 'deepseek-r1:32b', family: 'DeepSeek R1', paramsB: 32, quant: 'Q4_K_M', approxSizeMb: 20000, strengths: ['deep reasoning', 'red teaming'], kind: 'reasoning' },
  { tag: 'mistral-small3.2:24b', family: 'Mistral', paramsB: 24, quant: 'Q4_K_M', approxSizeMb: 15000, strengths: ['instruction following', 'structured output'], kind: 'chat' },
  { tag: 'phi4:14b', family: 'Phi-4', paramsB: 14, quant: 'Q4_K_M', approxSizeMb: 9100, strengths: ['logic', 'math-heavy tasks'], kind: 'reasoning' },
  { tag: 'codellama:13b', family: 'Code Llama', paramsB: 13, quant: 'Q4_K_M', approxSizeMb: 7400, strengths: ['code review debates'], kind: 'code' },
  { tag: 'qwen2.5-coder:14b', family: 'Qwen Coder', paramsB: 14, quant: 'Q4_K_M', approxSizeMb: 9000, strengths: ['code generation', 'API design'], kind: 'code' },
  { tag: 'command-r:35b', family: 'Command R', paramsB: 35, quant: 'Q4_K_M', approxSizeMb: 21000, strengths: ['RAG grounding', 'citations'], kind: 'chat' },
  { tag: 'bge-m3:latest', family: 'BGE-M3', paramsB: 0.6, quant: 'FP16', approxSizeMb: 1200, strengths: ['multilingual embeddings', 'retrieval'], kind: 'embedding' },
  { tag: 'qwen3-embedding:4b', family: 'Qwen3 Embed', paramsB: 4, quant: 'Q4_K_M', approxSizeMb: 2500, strengths: ['semantic similarity', 'consensus scoring'], kind: 'embedding' },
];

// Safety headroom multiplier: a model should only be declared a fit if its
// approximate footprint leaves ~20% headroom on the node.
const HEADROOM = 1.2;

export function registerCatalogRoutes(app: Express) {
  app.get('/api/v1/catalog/models', (req: Request, res: Response) => {
    const nodes = state.tailscaleNodes.map((n) => {
      // Capacity is only meaningful if the node reports a non-zero total.
      const measurable = n.vramTotalMb > 0;
      const freeMb = measurable ? Math.max(0, n.vramTotalMb - n.vramUsedMb) : null;
      return {
        id: n.id,
        name: n.name,
        status: n.status,
        os: n.os,
        gpuName: n.gpuName,
        vramTotalMb: n.vramTotalMb,
        vramUsedMb: n.vramUsedMb,
        ramTotalMb: n.ramTotalMb,
        pingMs: n.pingMs,
        meshType: n.meshType,
        hostedModels: n.hostedModels,
        hostedProviderIds: n.hostedProviderIds,
        endpoints: n.endpoints || {},
        measurable,
        freeMb,
        capacityNote: measurable
          ? undefined
          : 'Capacity not measurable remotely — verify on the node before pulling.',
      };
    });

    // Every model currently deployed anywhere in the fleet.
    const deployed = nodes.flatMap((n) =>
      n.hostedModels.map((m) => ({ nodeId: n.id, nodeName: n.name, model: m }))
    );

    const deployedTags = new Set(
      state.tailscaleNodes.flatMap((n) => n.hostedModels.map((m) => m.toLowerCase()))
    );

    const catalog = CATALOG.map((c) => {
      const fit = nodes.map((n) => {
        if (!n.measurable) return { nodeId: n.id, nodeName: n.name, fits: null as boolean | null, reason: 'capacity unknown' };
        const fits = c.approxSizeMb * HEADROOM <= (n.freeMb ?? 0);
        return {
          nodeId: n.id,
          nodeName: n.name,
          fits,
          reason: fits ? undefined : `needs ~${Math.round((c.approxSizeMb * HEADROOM) / 1024)}GB free, node has ~${Math.round((n.freeMb ?? 0) / 1024)}GB`,
        };
      });
      // Already deployed if any hosted model string matches the tag base name.
      const base = c.tag.split(':')[0].toLowerCase();
      const alreadyDeployed = [...deployedTags].some(
        (t) => t === c.tag.toLowerCase() || t.startsWith(base)
      );
      return { ...c, sizeIsApproximate: true, alreadyDeployed, fit, pullCommand: `ollama pull ${c.tag}` };
    });

    res.json({ nodes, deployed, catalog, generatedAt: new Date().toISOString() });
  });
}

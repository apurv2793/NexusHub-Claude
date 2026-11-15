# Claude Code ⇄ NexusHub bridge (roadmap W1)

**What it does.** A small connector (an MCP server, `scripts/mcp/nexushub-mcp.ts`) gives Claude Code two tools:

| Tool | What it does |
|---|---|
| `nexushub_ask` | Sends one job to the `claude.assist` service and returns the answer plus one line saying which model answered, on which machine, and how long it took. Inputs: `prompt` (required), `system`, `model` (pin one of the three below), `json`, `maxTokens`. |
| `nexushub_status` | Is NexusHub up, is `claude.assist` available, and which models each machine has loaded right now (the Studio Fleet page's "Memory & load"). |

`claude.assist` runs on local models only: Laguna S 2.1 on the Mac (LM Studio) first, then Ornith 1.5 on 419c, then Qwen 3.8 on 419c. One call at a time, a 10-minute limit, and the call text is kept 30 days so you can see what Claude handed off. A pinned model never falls back to another one.

The connector speaks plain JSON-RPC over stdin/stdout (no extra packages) and talks only to `http://127.0.0.1:3200`.

## The key (owner, once, after the deploy)

On the NexusHub Mac, from the repo folder. The key goes straight into the file and is never shown:

```bash
umask 077 && curl -s -X POST http://127.0.0.1:3200/api/v1/services/claude.assist/keys \
  -H 'Content-Type: application/json' -d '{"caller":"claude-code"}' \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)["apiKey"])' > data/service-keys/claude-assist.key \
  && chmod 600 data/service-keys/claude-assist.key
```

The connector reads the file on every call, so a new key works without restarting anything. Note: `scripts/rotate-service-key.py claude.assist claude-code` writes `data/service-keys/claude.assist.key` (with a dot); after a rotation, move that file to `claude-assist.key`.

## Register it with Claude Code (owner, after the deploy)

```bash
claude mcp add nexushub -- node --experimental-strip-types "/Users/apurv2793/Claude only/NexusHub/scripts/mcp/nexushub-mcp.ts"
```

Check it with `claude mcp list`. If Claude Code stops waiting on a long answer, raise its tool time limit (`MCP_TOOL_TIMEOUT`, in milliseconds).

## When to hand off

1. Send bulk drafting, summaries of long logs, test scaffolds and first-pass reviews to `nexushub_ask`.
2. Keep design decisions, security-sensitive code and anything the owner must approve with Claude.
3. Claude reads and checks every answer before using it. A local answer is a draft, never a result.
4. Never send secrets: no keys, tokens, passwords or `.env` contents in a prompt.
5. If `nexushub_status` shows the machines busy with product calls, do the job in Claude instead.

Tests: `tests/mcp-bridge.test.ts` (offline; stand-in models).

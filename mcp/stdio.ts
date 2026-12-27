import readline from 'node:readline';
import { handleMcpJsonRpc } from '../server/mcpServer';

// Standard JSON-RPC 2.0 over Stdio transport for Claude Desktop / Gemini CLI / Antigravity
const rl = readline.createInterface({
  input: process.stdin,
  terminal: false,
});

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const req = JSON.parse(trimmed);
    const resp = await handleMcpJsonRpc(req);
    if (req.id !== undefined) {
      process.stdout.write(JSON.stringify(resp) + '\n');
    }
  } catch (err) {
    process.stdout.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: err instanceof Error ? err.message : 'Parse error' },
      }) + '\n',
    );
  }
});

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { ToolCallTrace } from '../types.js';

export class ToolError extends Error {
  constructor(
    public tool: string,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export type AgentEmitter = (event: AgentEvent) => void;

/** A selectable quick-reply button attached to an assistant message. */
export interface AgentOption {
  label: string;
  value: string;
  tone?: 'primary' | 'secondary';
  icon?: 'check' | 'x' | 'plus' | 'arrow';
}

export type AgentEvent =
  | { type: 'session'; session_id: string }
  | { type: 'tool_call'; id: string; name: string; arguments: Record<string, unknown> }
  | {
      type: 'tool_result';
      id: string;
      name: string;
      ok: boolean;
      summary: string;
      duration_ms: number;
    }
  | { type: 'text'; delta: string }
  | { type: 'cart'; cart: unknown }
  | { type: 'preview'; preview: unknown }
  | { type: 'order'; order: unknown }
  | { type: 'group'; group: unknown; share_path: string }
  | { type: 'pending'; kind: string | null; question?: string }
  | { type: 'options'; options: AgentOption[] }
  | { type: 'done'; tool_calls: number; latency_ms: number }
  | { type: 'error'; message: string };

function summarize(name: string, result: Record<string, unknown>): string {
  switch (name) {
    case 'search_restaurants':
      return `${result.count} restaurant(s) in ${String(result.city ?? '')}`;
    case 'get_menu':
      return `${result.count} dish(es)`;
    case 'add_to_cart':
      return String(result.message ?? 'Added to cart');
    case 'view_cart': {
      const cart = result.cart as { itemCount?: number; subtotal?: number } | undefined;
      return `Cart: ${cart?.itemCount ?? 0} item(s), subtotal ₹${cart?.subtotal ?? 0}`;
    }
    case 'preview_order':
      return `Confirmation ${String(result.confirmation_id ?? '')} created`;
    case 'place_order': {
      const order = result.order as { id?: string; status?: string } | undefined;
      return `Order ${order?.id ?? ''} ${order?.status ?? ''}`;
    }
    case 'track_order': {
      const order = result.order as { id?: string; status?: string } | undefined;
      return `Order ${order?.id ?? ''} is ${order?.status ?? ''}`;
    }
    case 'cancel_order':
      return String(result.message ?? 'Order cancelled');
    case 'update_cart_item':
    case 'clear_cart': {
      const cart = result.cart as { itemCount?: number } | undefined;
      return `Cart: ${cart?.itemCount ?? 0} item(s)`;
    }
    case 'get_profile':
      return 'Profile loaded';
    case 'get_suggestions': {
      const list = result.suggestions as Array<{ dish_name?: string; restaurant?: { name?: string } }> | undefined;
      const weather = result.weather as { label?: string; effective_label?: string } | undefined;
      const meal = result.meal as { label?: string } | undefined;
      const condition = weather?.effective_label ?? weather?.label ?? '';
      return `${list?.length ?? 0} suggestion(s) for ${[condition, meal?.label].filter(Boolean).join(' ')}`;
    }
    case 'create_group_order':
      return `Group ${String(result.code ?? '')} started at ${String((result.group as { restaurant?: { name?: string } } | undefined)?.restaurant?.name ?? '')}`;
    case 'get_group_order': {
      const group = result.group as { code?: string; status?: string; summary?: { item_count?: number } } | undefined;
      return `Group ${group?.code ?? ''}: ${group?.summary?.item_count ?? 0} item(s), ${group?.status ?? ''}`;
    }
    default:
      return 'ok';
  }
}

export class McpToolbox {
  readonly calls: ToolCallTrace[] = [];

  constructor(
    private readonly client: Client,
    private readonly emit: AgentEmitter,
  ) {}

  async call<T = Record<string, unknown>>(
    name: string,
    args: Record<string, unknown> = {},
  ): Promise<T> {
    const id = `tc_${this.calls.length + 1}`;
    const started = Date.now();
    this.emit({ type: 'tool_call', id, name, arguments: args });
    try {
      const result = await this.client.callTool({ name, arguments: args });
      const duration = Date.now() - started;
      const content = (result.content ?? []) as Array<{ type: string; text?: string }>;
      const text = content
        .filter((c) => c.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text as string)
        .join('\n');
      if (result.isError) {
        const message = text || 'Tool call failed';
        const code = message.includes(':') ? message.split(':')[0].trim() : 'TOOL_ERROR';
        this.calls.push({ id, name, arguments: args, ok: false, summary: message, durationMs: duration });
        this.emit({ type: 'tool_result', id, name, ok: false, summary: message, duration_ms: duration });
        throw new ToolError(name, code, message);
      }
      let data: Record<string, unknown>;
      if (result.structuredContent && typeof result.structuredContent === 'object') {
        data = result.structuredContent as Record<string, unknown>;
      } else {
        try {
          data = JSON.parse(text) as Record<string, unknown>;
        } catch {
          data = { text };
        }
      }
      const summary = summarize(name, data);
      this.calls.push({ id, name, arguments: args, ok: true, summary, durationMs: duration });
      this.emit({ type: 'tool_result', id, name, ok: true, summary, duration_ms: duration });
      return data as T;
    } catch (err) {
      if (err instanceof ToolError) throw err;
      const duration = Date.now() - started;
      const message = err instanceof Error ? err.message : 'Tool call failed';
      this.calls.push({ id, name, arguments: args, ok: false, summary: message, durationMs: duration });
      this.emit({ type: 'tool_result', id, name, ok: false, summary: message, duration_ms: duration });
      throw new ToolError(name, 'TOOL_ERROR', message);
    }
  }
}

export interface OpenToolbox {
  toolbox: McpToolbox;
  close: () => Promise<void>;
}

/** Real MCP client over Streamable HTTP — Genie uses the same tools as any external assistant. */
export async function openToolbox(
  baseUrl: string,
  token: string,
  emit: AgentEmitter,
): Promise<OpenToolbox> {
  const transport = new StreamableHTTPClientTransport(new URL('/mcp', baseUrl), {
    requestInit: {
      headers: { Authorization: `Bearer ${token}` },
    },
  });
  const client = new Client({ name: 'twiggy-genie-agent', version: '1.0.0' });
  await client.connect(transport);
  return {
    toolbox: new McpToolbox(client, emit),
    close: async () => {
      try {
        await client.close();
      } catch {
        // ignore close errors
      }
    },
  };
}

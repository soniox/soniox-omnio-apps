// The two agents of the airlines demo, one file each. Each has its own
// instructions, its own tool set, and its own conversation (resume chain) per
// visitor:
//   assistant      Skye, in the side panel: books, manages, supports, on any tab.
//   support-agent  Alex, at Soniox Air support, by phone call or by chat.
// An agent lists the tools it gets (server/tools/) and may word a description
// for its own channel.
import type { Tool } from "../../../../shared/server/index.ts";
import { ACTIONS, SCREEN_TOOLS, toJsonSchema } from "../tools/index.ts";
import { ASSISTANT } from "./assistant.ts";
import { SUPPORT_AGENT } from "./support-agent.ts";

export interface AgentSpec {
  id: "assistant" | "support-agent";
  /** The name the agent introduces itself with. */
  persona: string;
  title: string;
  instructions: string;
  tools: string[];
  descriptions?: Record<string, string>;
}

export interface Agent extends Omit<AgentSpec, "tools" | "descriptions"> {
  tools: Extract<Tool, { type: "function" }>[];
}

function build(spec: AgentSpec): Agent {
  const tools = spec.tools.map((name) => {
    const a = Object.hasOwn(ACTIONS, name) ? ACTIONS[name] : undefined;
    const t = a ?? (Object.hasOwn(SCREEN_TOOLS, name) ? SCREEN_TOOLS[name] : undefined);
    if (!t) {
      throw new Error(`agent ${spec.id}: no tool ${name} in server/tools/`);
    }

    return {
      type: "function" as const,
      name,
      description: spec.descriptions?.[name] ?? t.description,
      parameters: toJsonSchema(a?.toolInput ?? t.input),
    };
  });

  return { id: spec.id, persona: spec.persona, title: spec.title, instructions: spec.instructions, tools };
}

export const AGENTS = { assistant: build(ASSISTANT), "support-agent": build(SUPPORT_AGENT) } as const;

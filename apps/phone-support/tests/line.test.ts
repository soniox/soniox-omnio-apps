// The phone line gateway (server/line.ts) between a scripted handset and a fake
// Omnio: the handset gets the ready message rewritten for 8 kHz PCM and Omnio's
// μ-law as PCM, never a tool call; its playback reports reach Omnio as
// positions (a cancelled output's final one too); and hang_up waits for the goodbye
// to play, answers, then stops.
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import websocket from "@fastify/websocket";
import Fastify from "fastify";
import WebSocket, { WebSocketServer } from "ws";
import type { InteractionGrant } from "../../../shared/server/index.ts";
import { issueCall, registerLine } from "../server/line.ts";
import { SupportService } from "../server/service.ts";
import { TOOLS } from "../server/tools.ts";

type Msg = Record<string, unknown>;

/** Messages of a socket, awaited one by one. Binary messages come as Buffers. */
function inbox(ws: WebSocket) {
  const queue: (Msg | Buffer)[] = [];
  const waiting: ((m: Msg | Buffer) => void)[] = [];
  ws.on("message", (data, isBinary) => {
    const m = isBinary ? (data as Buffer) : (JSON.parse(String(data)) as Msg);
    const w = waiting.shift();
    if (w) w(m);
    else queue.push(m);
  });
  const next = () =>
    queue.length
      ? Promise.resolve(queue.shift()!)
      : new Promise<Msg | Buffer>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error("no message within 2 s")), 2000);
          waiting.push((m) => (clearTimeout(timer), resolve(m)));
        });
  return { next, json: async () => (await next()) as Msg, pending: () => queue.length };
}

test("the gateway carries a call between the handset and Omnio, and hangs up after the goodbye", async (t) => {
  // The fake Omnio: answers like the Interactions API, in μ-law at 8 kHz.
  const omnio = new WebSocketServer({ port: 0 });
  const upstream = new Promise<{ ws: WebSocket; auth: string | undefined }>((resolve) =>
    omnio.on("connection", (ws, req) => resolve({ ws, auth: req.headers.authorization })),
  );
  t.after(() => omnio.close());

  const app = Fastify();
  await app.register(websocket);
  const connected: string[] = [];
  await app.register(async (scope) => {
    await registerLine(scope, new SupportService(new DatabaseSync(":memory:")), async () =>
      ({ interaction_id: "int-1", ws_url: `ws://127.0.0.1:${(omnio.address() as AddressInfo).port}/`, temp_api_key: "temp-key", expires_at: "" }) as InteractionGrant,
    );
  });
  await app.listen({ port: 0, host: "127.0.0.1" });
  t.after(() => app.close());

  const token = issueCall({
    context: { visitor: "v", kind: "inbound", callerNumber: "+1 510 555 0142", ticketId: null },
    instructions: "",
    tools: TOOLS,
    opening: { mode: "user" },
    resumeFrom: null,
    onConnected: (id) => connected.push(id),
  });
  const handset = new WebSocket(`ws://127.0.0.1:${(app.server.address() as AddressInfo).port}/line`, ["soniox-api-key", token]);
  const phone = inbox(handset);

  const { ws: line, auth } = await upstream;
  assert.equal(auth, "Bearer temp-key", "the gateway joins with the grant's temporary key");
  const omnioIn = inbox(line);
  const say = (m: Msg) => line.send(JSON.stringify(m));
  say({ type: "interaction_ready", interaction_id: "int-1", input_format: "mulaw", input_sample_rate: 8000, input_num_channels: 1, output_sample_rate: 8000, output_format: "mulaw" });

  const ready = await phone.json();
  assert.deepEqual(ready, { type: "interaction_ready", interaction_id: "int-1", input_format: "pcm_s16le", input_sample_rate: 8000, input_num_channels: 1, output_sample_rate: 8000, output_format: "pcm_s16le" });
  assert.deepEqual(connected, ["int-1"]);

  // The caller speaks: 16-bit PCM in, μ-law out.
  handset.send(Buffer.alloc(320));
  const spoken = await omnioIn.next();
  assert.ok(Buffer.isBuffer(spoken) && spoken.length === 160);

  // The caller talks over Omnio: the server cancels the output, the handset drops it and
  // reports how far it got, and that final position reaches Omnio.
  say({ type: "agent_output_start", output_index: 0 });
  say({ type: "agent_output_audio", output_index: 0, audio: Buffer.alloc(160, 0xff).toString("base64"), timestamps: null });
  say({ type: "agent_output_cancel", output_index: 0, cause: "user" });
  assert.deepEqual(await phone.json(), { type: "agent_output_start", output_index: 0 });
  assert.equal((await phone.json()).type, "agent_output_audio");
  assert.deepEqual(await phone.json(), { type: "agent_output_cancel", output_index: 0, cause: "user" });
  handset.send(JSON.stringify({ type: "position", output_index: 0, played_s: 0.005, done: true }));
  assert.deepEqual(await omnioIn.json(), { type: "position", output_index: 0, played_s: 0.005, done: true });

  // Omnio says goodbye and hangs up in the same turn.
  say({ type: "agent_output_start", output_index: 1 });
  say({ type: "agent_output_audio", output_index: 1, audio: Buffer.alloc(160, 0xff).toString("base64"), timestamps: null });
  say({ type: "agent_output_end", output_index: 1 });
  say({ type: "tool_call", call_id: "c1", name: "hang_up", arguments: "{}" });
  assert.deepEqual(await phone.json(), { type: "agent_output_start", output_index: 1 });
  const audio = await phone.json();
  assert.equal(audio.type, "agent_output_audio");
  assert.equal(Buffer.from(String(audio.audio), "base64").length, 320, "the handset gets 16-bit PCM");
  assert.equal(audio.timestamps, null);
  assert.deepEqual(await phone.json(), { type: "agent_output_end", output_index: 1 });

  // Nothing is answered while the goodbye still plays on the handset.
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(omnioIn.pending(), 0);
  assert.equal(phone.pending(), 0, "the tool call never reaches the handset");

  handset.send(JSON.stringify({ type: "position", output_index: 1, played_s: 0.01 }));
  assert.deepEqual(await omnioIn.json(), { type: "position", output_index: 1, played_s: 0.01, done: false });
  handset.send(JSON.stringify({ type: "position", output_index: 1, played_s: 0.02, done: true }));
  assert.deepEqual(await omnioIn.json(), { type: "position", output_index: 1, played_s: 0.02, done: true });
  assert.deepEqual(await omnioIn.json(), { type: "tool_result", call_id: "c1", result: "Hung up." });
  assert.deepEqual(await omnioIn.json(), { type: "stop" });

  const closed = new Promise((r) => handset.on("close", r));
  say({ type: "interaction_ended", reason: "client_stop", message: null });
  assert.deepEqual(await phone.json(), { type: "interaction_ended", reason: "client_stop", message: null });
  await closed;
});

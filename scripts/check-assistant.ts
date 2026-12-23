import { lines, previewAnswer } from "../src/lib/ai-stream";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { POST } from "../src/app/api/assistant/route";
import { mockCV } from "../src/lib/mock-cv";
import { cvGroundingText } from "../src/lib/ai-scope";
import { applySuggestion, languages, modes, recentHistory, settings, targetsFor } from "../src/lib/career-assistant";
import { archiveSchema, compactTurn } from "../src/lib/chat-history";
import en from "../messages/en.json";
import fr from "../messages/fr.json";

async function main() {
  assert.deepEqual(Object.keys(en.Coach).sort(), Object.keys(fr.Coach).sort());
  for (const mode of modes) {
    for (const label of [mode, ...settings[mode], "title_" + mode, "placeholder_" + mode, "option_" + mode])
      assert.ok(label in en.Coach, label);
  }
  const cv = mockCV("plume", "en");
  const context = cvGroundingText(cv);
  assert.ok(!context.includes(cv.personalInfo.email));
  const targets = targetsFor(cv, null, "experience");
  const compact = compactTurn({
    id: 1, mode: "suggest", model: "test", prompt: "Review", targets,
    reply: { answer: "Try this", suggestions: [{ index: 1, reason: "Clarity", after: "Revised." }] },
  });
  assert.deepEqual(compact.targets, [targets[1]]);
  assert.equal(compact.reply.suggestions?.[0].index, 0);
  const saved = { id: 2, mode: "suggest", option: "all", tone: "warm", draft: "Draft",
    attachCV: false, attachJob: false, includeHistory: false, turns: [compact] };
  const archive = { active: 2, sessions: [saved] };
  assert.equal(archiveSchema.parse(archive).sessions[0].draft, "Draft");
  const mixed = { ...saved, mode: "chat", option: "short", turns: [compact, { ...compact, id: 2, mode: undefined }] };
  const restored = archiveSchema.parse({ active: 2, sessions: [mixed] }).sessions[0];
  assert.equal(restored.turns[0].mode, "suggest");
  assert.equal(restored.turns[1].mode, undefined); // legacy archives
  assert.equal(archiveSchema.safeParse({ ...archive, active: 1 }).success, false);
  assert.equal(archiveSchema.safeParse({ ...archive, sessions: [saved, saved] }).success, false);
  assert.equal(archiveSchema.safeParse({ ...archive, sessions: [{ ...saved, option: "hr" }] }).success, false);
  assert.equal(archiveSchema.safeParse({ ...archive, sessions: [{ ...saved, turns: [{ ...compact, targets: [] }] }] }).success, false);
  assert.equal(archiveSchema.safeParse({ ...archive, sessions: [{ ...saved, turns: Array(25).fill(compact) }] }).success, false);
  const original = structuredClone(cv);
  const first = targets[0];
  const rewrite = first.before + " Improved clarity.";
  const next = applySuggestion(cv, null, first, rewrite)?.cv;
  assert.ok(next);
  assert.equal(next.experiences[0].bullets[0], rewrite);
  assert.deepEqual(cv, original);
  assert.equal(applySuggestion(next, null, first, rewrite), null);
  assert.equal(applySuggestion(cv, null, first, rewrite + " 15 years"), null);
  assert.equal(applySuggestion(cv, null, first, "<b>" + rewrite + "</b>"), null);
  const another = applySuggestion(next, null, targets[1], targets[1].before + " Improved clarity.")?.cv;
  assert.equal(another?.experiences[0].bullets[0], rewrite);
  const letter = { recipientName: "", recipientCompany: "", recipientAddress: "", date: "", subject: "Hello",
    salutation: "", paragraphs: ["First.", "Second."], signOff: "", signature: "private" };
  const revised = applySuggestion(cv, letter, targetsFor(cv, letter, "letter")[1], "Revised.")?.letter;
  assert.deepEqual(revised?.paragraphs, ["First.", "Revised."]);
  assert.equal(revised?.signature, "private");
  const history = Array.from({ length: 10 }, (_, i) => ({ prompt: "Question " + i, answer: "Response" }));
  assert.deepEqual(recentHistory(history), history.slice(-6));
  assert.deepEqual(recentHistory([{ prompt: "x", answer: "x".repeat(12000) }]), []);

  let reply: unknown = { answer: "A practical next step." };
  let payload = "";
  globalThis.fetch = async (_, init) => {
    payload = String(init?.body);
    assert.doesNotMatch(payload, /fixture-key|jane\.doe@example\.com/);
    return Response.json({ choices: [{ message: { content: JSON.stringify(reply) } }] });
  };
  let ip = 1;
  const send = (mode: string, option: string, prompt = "Help me prepare.", stream = false) => POST(new NextRequest("http://localhost/api/assistant", {
    method: "POST", headers: { ...(stream && { Accept: "application/x-ndjson" }), "x-forwarded-for": "10.1.2." + ip++ },
    body: JSON.stringify({ provider: "groq", apiKey: "fixture-key", model: "", locale: "en", mode, option,
      prompt, tone: "professional", job: "JOB_REFERENCE", history: history.slice(-2), document: context,
      fields: mode === "suggest" ? ["Created 3 tools.", "Led a team."] : [] }),
  }));
  assert.equal((await send("chat", "short")).status, 200);
  assert.equal((await send("interview", "technical")).status, 200);
  assert.match(payload, /Question 9/);
  assert.match(payload, /JOB_REFERENCE/);
  assert.equal((await send("email", "thanks")).status, 502);
  reply = { subject: "Thank you", answer: "Dear team" };
  assert.equal((await (await send("email", "thanks")).json()).subject, "Thank you");
  for (const language of languages) {
    assert.equal((await send("translate", language)).status, 200);
    assert.doesNotMatch(payload, /JOB_REFERENCE|Question 9|Sample SaaS/);
  }
  assert.equal((await send("translate", "en", "3 sites")).status, 502);
  const good = { index: 1, after: "Managed a team.", reason: "Clarity" };
  reply = { answer: "More specific verbs.", suggestions: [good, good,
    { ...good, index: 0, after: "Created 10 tools." }, { ...good, index: 99 }] };
  assert.deepEqual((await (await send("suggest", "all")).json()).suggestions, [good]);
  reply = {};
  assert.equal((await send("chat", "short")).status, 502);
  assert.equal((await send("chat", "technical")).status, 400);
  assert.equal((await send("chat", "short", " ")).status, 400);
  assert.equal((await send("chat", "short", "a".repeat(10001))).status, 400);
  assert.equal(previewAnswer('{"answer":"A\\nB\\u00'), "A\nB");
  const encoder = new TextEncoder();
  let upstream!: ReadableStreamDefaultController<Uint8Array>;
  globalThis.fetch = async (_, init) => {
    payload = String(init?.body);
    return new Response(new ReadableStream({ start(c) { upstream = c; } }), {
      headers: { "Content-Type": "text/event-stream" },
    });
  };
  const response = await send("chat", "balanced", "Bonjour !", true);
  assert.equal(JSON.parse(payload).stream, true);
  assert.match(JSON.parse(payload).model, /-20b$/);
  assert.doesNotMatch(payload, /JOB_REFERENCE|Question 9/);
  assert.deepEqual(JSON.parse(JSON.parse(payload).messages[1].content), { option: "balanced", prompt: "Bonjour !" });
  const events = lines(response.body!);
  const push = (content: string) => {
    const bytes = encoder.encode("data: " + JSON.stringify({ choices: [{ delta: { content } }] }) + "\r\n\r\n");
    for (const byte of bytes) upstream.enqueue(Uint8Array.of(byte));
  };
  push('{"answer":"Déjà');
  assert.deepEqual(JSON.parse((await events.next()).value!), { preview: "Déjà" });
  push(' prêt."}');
  upstream.enqueue(encoder.encode("data: [DONE]\n\n"));
  upstream.close();
  const remaining = [];
  for await (const line of events) remaining.push(JSON.parse(line));
  assert.equal(remaining.at(-1).body.answer, "Déjà prêt.");
  assert.equal(remaining.at(-1).status, 200);
  console.log("Assistant checks passed with a simulated provider.");
}
void main();

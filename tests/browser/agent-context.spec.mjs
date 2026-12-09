import assert from "node:assert/strict";
import {startFixture} from "./fixture.mjs";

const fixture = await startFixture();
try {
  await fixture.context.route("**/js/prompt_studio.js", async route => {
    const response = await route.fetch();
    await route.fulfill({response, body: await response.text() + "\nexport {finishPromptAgent, refreshWorkflowControls};"});
  });
  const page = await fixture.newPage();
  await page.route("**/vision-capability", route => route.fulfill({json: {available: true}}));
  const turns = [];
  await page.route("**/promptstudio/prompt-studio/chat", route => {
    turns.push(route.request().postDataJSON());
    return route.fulfill({json: {message: "Use a wider shot to reveal the spout."}});
  });
  await page.locator("#promptstudio-toggle-consult").click();
  await page.evaluate(async () => {
    const base = "/extensions/ComfyUI_PromptStudio/js/";
    const {state} = await import(base + "prompt-studio/core/state.js");
    const {normalizeConsultAgent} = await import(base + "prompt-studio/consult/model.js");
    const {finishPromptAgent, refreshWorkflowControls} = await import(base + "prompt_studio.js");
    state.workflowProfiles = [{id:"teapot", name:"Teapot", kind:"create", promptNodeId:"1", loraNodes:[], modelNodes:[]}];
    refreshWorkflowControls();
    const chat = state.chats.find(item => item.id === state.activeChatId);
    chat.consultAgentMode = true;
    chat.consultAgent = normalizeConsultAgent({
      goal: "Make a green teapot", status: "evaluating", active: true,
      rubric: {summary: "One visible spout", criteria: [{id:"spout", description:"Show the spout"}]},
      bestIterationId: "second", iterations: [{id:"second", index:2, status:"complete",
        candidate:{prompt:"A celadon teapot in profile"}, evaluation:{score:78, summary:"Spout cropped"},
        generation:{images:[{filename:"teapot.png", type:"output", subfolder:""}]}}],
    });
    finishPromptAgent("complete", "", chat.id);
  });
  const input = page.locator("#promptstudio-consult-input");
  const send = page.locator("#promptstudio-consult-send");
  const toggle = page.locator("#promptstudio-consult-toggle-agent");
  assert.equal(await send.textContent(), "Send");
  await input.fill("Why did iteration two score poorly?");
  await send.click();
  await page.locator(".promptstudio-consult-message-assistant").filter({hasText:"Use a wider shot"}).waitFor();
  assert.equal(turns.length, 1);
  assert.equal(turns[0].messages.at(-1).text, "Why did iteration two score poorly?");
  assert.match(turns[0].messages[0].text, /Make a green teapot/);
  const report = turns[0].messages[1].text;
  for (const phrase of ["One visible spout", "Iteration 2 (best)", "78/100", "Spout cropped", "A celadon teapot in profile"]) {
    assert.ok(report.includes(phrase), phrase);
  }
  await toggle.click();
  await toggle.click();
  assert.equal(await send.textContent(), "Send");
  await toggle.click();
  const compile = page.waitForRequest(req => req.url().endsWith("/promptstudio/prompt-studio/agent") && req.method() === "POST");
  await page.route("**/promptstudio/prompt-studio/agent", route => route.fulfill({status:400, json:{error:"Fixture stopped after compile request"}}));
  await input.fill("Try that suggestion");
  await send.click();
  const payload = (await compile).postDataJSON();
  assert.equal(payload.phase, "compile");
  assert.match(payload.goal, /Try that suggestion/);
  assert.deepEqual(payload.conversation_context.map(item => item.text), [
    turns[0].messages[0].text, report, "Why did iteration two score poorly?", "Use a wider shot to reveal the spout.",
  ]);
  await page.getByText("Fixture stopped after compile request", {exact:true}).first().waitFor();
  assert.deepEqual(fixture.errors, []);
} finally {
  await fixture.close();
}

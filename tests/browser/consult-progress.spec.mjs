import assert from "node:assert/strict";
import {startFixture} from "./fixture.mjs";
import {consultAnswerText, normalizeConsultMessage} from "../../web/js/prompt-studio/consult/model.js";

const fixture = await startFixture();
try {
  await fixture.context.route("**/js/prompt_studio.js", async route => {
    const response = await route.fetch();
    await route.fulfill({response, body: await response.text() + "\nexport {renderConsultHistory,setConsultJobProgress};"});
  });
  const page = await fixture.newPage();
  await page.locator("#promptstudio-toggle-consult").click();
  const transcript = "**1. Frame the task**\nDraft\n**2. Create a field-specific expert panel**\nNotes\n**Final Answer**\nKeep this reply.";
  let request;
  await page.route("**/promptstudio/prompt-studio/chat", route => {
    request = route.request().postDataJSON();
    return route.fulfill({json: {message: transcript}});
  });
  await page.locator("#promptstudio-consult-input").fill("Help me refine a prompt.");
  await page.locator("#promptstudio-consult-send").click();
  const answer = page.locator(".promptstudio-consult-message-assistant .promptstudio-consult-message-text");
  await answer.filter({hasText:"Keep this reply."}).waitFor();
  assert.equal(await answer.textContent(), "Keep this reply.");
  assert.equal(request.thinking_mode, "Disabled");
  const saved = normalizeConsultMessage({role:"assistant", variants:[{text:transcript}, {text:"<think>private</think>Alternate reply"}]});
  assert.equal(saved.variants[0].text, "Keep this reply.");
  assert.equal(saved.text, "Alternate reply");
  assert.equal(consultAnswerText("<thinking>unfinished"), "");
  assert.equal(consultAnswerText("<|channel>thought\nhidden<channel|>Hello"), "Hello");
  assert.equal(normalizeConsultMessage({role:"user", text:transcript}).text, transcript);
  const ordinaryHeading = "Example\n**Final Answer**\nExample text";
  assert.equal(consultAnswerText(ordinaryHeading), ordinaryHeading);
  const consult = page.locator("#promptstudio-consult");
  const history = page.locator("#promptstudio-consult-history");
  const tools = page.locator("#promptstudio-consult-tools");
  const draft = page.locator("#promptstudio-consult-input");
  const settings = page.locator("#promptstudio-consult-toggle-generation-settings");
  const attachments = page.locator("#promptstudio-consult-toggle-attachments");
  const back = page.getByRole("button", {name:"Back to chat"});
  await draft.fill("Keep this draft");
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({width, height: 900});
    const composer = await page.locator("#promptstudio-consult-input").boundingBox();
    const send = await page.locator("#promptstudio-consult-send").boundingBox();
    assert.ok(composer.height <= 50 && send.x >= composer.x + composer.width);
    const closed = await consult.boundingBox();
    const readingArea = await history.boundingBox();
    assert.ok(closed.height < 450, "Short conversations should fit their contents");
    if (width === 1440) assert.equal(closed.width, 880);
    await settings.click();
    assert.equal(await page.locator("#promptstudio-consult-thinking option:checked").textContent(), "Use main setting (Off)");
    async function checkToolsLayout() {
      const box = await tools.boundingBox();
      assert.equal(await back.evaluate(el => el === document.activeElement), true);
      if (width === 390) {
        assert.ok(await history.isHidden());
        assert.ok(box.width <= closed.width && box.width >= closed.width - 2);
      } else {
        assert.ok(box.x + box.width <= readingArea.x);
        assert.deepEqual(await history.boundingBox(), readingArea);
        assert.deepEqual(await draft.boundingBox(), composer);
        assert.ok((await consult.boundingBox()).width > closed.width);
      }
    }
    await checkToolsLayout();
    if (width === 390) await back.click();
    await attachments.click();
    await checkToolsLayout();
    assert.ok(await page.locator("#promptstudio-consult-generation-settings").isHidden());
    await page.locator("#promptstudio-consult-attach-main").check();
    assert.equal(await page.locator("#promptstudio-consult-attachment-summary").textContent(), "1 context");
    await page.keyboard.press("Escape");
    assert.ok(await tools.isHidden());
    assert.ok(await attachments.evaluate(el => el === document.activeElement));
    assert.deepEqual(await history.boundingBox(), readingArea);
    assert.equal(await draft.inputValue(), "Keep this draft");
    await page.evaluate(async () => {
      const m = await import("/extensions/ComfyUI_PromptStudio/js/prompt_studio.js");
      const {state} = await import("/extensions/ComfyUI_PromptStudio/js/prompt-studio/core/state.js");
      const chat = state.chats.find(c => c.id === state.activeChatId);
      chat.consultPendingJob = {job_id: "layout-test", progress: "Processing..."};
      m.renderConsultHistory();
      window.consultTest = {m, state, chat};
    });
    for (const count of [235, 12345]) {
      await page.evaluate(count => {
        const {m, chat} = window.consultTest;
        m.setConsultJobProgress(chat.id, count === 235 ? "Processing..." : "Waiting for the local model to finish processing the request...", count);
      }, count);
      const bubble = page.locator(".promptstudio-consult-message-pending");
      const tokens = bubble.locator("[data-consult-token-count]");
      assert.equal(await tokens.textContent(), await page.evaluate(count => `${count.toLocaleString()} tokens`, count));
      const boxes = await Promise.all([bubble, bubble.locator("[data-consult-pending]"), bubble.locator("button"), tokens].map(locator => locator.boundingBox()));
      const [outer, ...children] = boxes;
      for (const child of children) {
        assert.ok(child.x >= outer.x && child.y >= outer.y);
        assert.ok(child.x + child.width <= outer.x + outer.width + 1);
        assert.ok(child.y + child.height <= outer.y + outer.height + 1);
      }
      for (let i = 0; i < children.length; i++) for (let j = i + 1; j < children.length; j++) {
        const a = children[i], b = children[j];
        assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y, "Progress text, Cancel and tokens must not overlap");
      }
    }
    const cancel = page.locator(".promptstudio-consult-message-pending button");
    if (width === 1280) {
      await cancel.focus();
      await page.keyboard.press("Enter");
    } else await cancel.click();
    await page.waitForFunction(() => !document.querySelector(".promptstudio-consult-message-pending"));
  }
  await page.setViewportSize({width:1440, height:900});
  await page.route("**/promptstudio/prompt-studio/chat", route => route.fulfill({json:{message:"A longer conversation.\n".repeat(150)}}));
  await draft.fill("Give me the full version");
  await page.locator("#promptstudio-consult-send").click();
  await answer.filter({hasText:"A longer conversation."}).waitFor();
  const longWindow = await consult.boundingBox();
  assert.equal(longWindow.height, 680);
  const position = await history.evaluate(el => { el.scrollTop = 90; return el.scrollTop; });
  assert.ok(position > 0);
  await attachments.click();
  await page.getByText("Experiment and agent options", {exact:true}).click();
  assert.equal((await consult.boundingBox()).height, longWindow.height);
  assert.equal(await history.evaluate(el => el.scrollTop), position);
  await back.click();
  assert.equal(await history.evaluate(el => el.scrollTop), position);
  assert.deepEqual(fixture.errors, []);
  console.log("PASS Consult side panels, draft, scroll and focus retention, progress and cancellation at desktop, tablet and phone widths");
} finally { await fixture.close(); }

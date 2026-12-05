import { expect, it } from "vitest";
import { checkedChatStream } from "../server/checked-chat-stream";

it("checks phrases split across tokens before emitting them", async () => {
  const encoder = new TextEncoder();
  let finished = false;
  const input = new ReadableStream<Uint8Array>({
    start(c) {
      for (const content of ["무조", "건 승인", "됩니다. ", "자료를 확인해요."]) {
        c.enqueue(encoder.encode(JSON.stringify({message:{content},done:false})+"\n"));
      }
      c.enqueue(encoder.encode(JSON.stringify({done:true})+"\n"));
      c.close();
    },
  });
  const result = await new Response(checkedChatStream(input, s => s.replace("무조건 승인", "기관 심사 후 결정"), () => { finished = true; })).text();
  expect(result).not.toContain("무조건 승인");
  expect(result).toContain("기관 심사 후 결정");
  expect(result).toContain('"done":true');
  expect(finished).toBe(true);
});

it("reports interrupted generation without claiming completion", async () => {
  const input = new ReadableStream<Uint8Array>({start(c) { c.close(); }});
  const result = await new Response(checkedChatStream(input, s => s, () => {})).text();
  expect(result).toContain('"error"');
  expect(result).not.toContain('"done":true');
});

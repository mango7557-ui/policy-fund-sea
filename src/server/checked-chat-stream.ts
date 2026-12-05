/** Hold incomplete sentences so split tokens are checked together before publication. */
export function checkedChatStream(
  upstream: ReadableStream<Uint8Array>,
  clean: (text: string) => string,
  finish: () => void,
) {
  const reader = upstream.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let cancelled = false;
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let lines = "";
      let pending = "";
      let completed = false;
      const emit = (text: string, done = false) => {
        controller.enqueue(encoder.encode(JSON.stringify({ message: { content: text }, done }) + "\n"));
      };
      try {
        while (!completed && !cancelled) {
          const part = await reader.read();
          lines += decoder.decode(part.value, { stream: !part.done });
          const events = lines.split("\n");
          lines = part.done ? "" : events.pop() || "";
          for (const line of events.filter(value => value.trim())) {
            const event = JSON.parse(line);
            if (event.error) throw Error("Generation failed");
            pending += event.message?.content || "";
            if (pending.length > 16000) throw Error("Response too long");
            const end = pending.match(/^[\s\S]*?[.!?。！？](?:\s|$)/)?.[0];
            // Thinking markup is held until the full response is available.
            if (end && !pending.includes("<")) {
              emit(clean(end) + " ");
              pending = pending.slice(end.length);
            }
            if (event.done === true) {
              emit(clean(pending), true);
              completed = true;
              break;
            }
          }
          if (part.done) break;
        }
        if (!completed && !cancelled) throw Error("Incomplete generation");
        if (!cancelled) controller.close();
      } catch {
        if (!cancelled) {
          controller.enqueue(encoder.encode(JSON.stringify({error:"응답이 중단됐습니다. 다시 시도해 주세요."}) + "\n"));
          controller.close();
        }
      } finally {
        finish();
        await reader.cancel().catch(() => {});
      }
    },
    async cancel() {
      cancelled = true;
      finish();
      await reader.cancel().catch(() => {});
    },
  });
}

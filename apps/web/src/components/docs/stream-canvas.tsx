import { useState } from "react";
import { StreamingMarkdownView } from "@jul-editor/plugins/stream";

export default function StreamCanvas({ locale }: { locale: "ko" | "en" }) {
  const ko = locale === "ko";
  const chunks = ko ? ["# 배송 안내\n\n", "주문은 **오늘", " 오후** 출발합니다.", "\n\n- 송장 번호를 확인하세요."]
    : ["# Shipping update\n\n", "Your order ships **this", " afternoon**.", "\n\n- Check the tracking number."];
  const [count, setCount] = useState(1);
  const done = count === chunks.length;
  return <div className="docs-live">
    <div className="docs-live-head">
      <strong>{ko ? "Markdown 미리보기" : "Markdown preview"}</strong>
      <button type="button" onClick={() => setCount(done ? 1 : count + 1)}>
        {done ? (ko ? "다시 시작" : "Restart") : (ko ? "다음 조각 받기" : "Receive next chunk")}
      </button>
    </div>
    <StreamingMarkdownView className="editor-content docs-demo-content" text={chunks.slice(0, count).join("")} done={done} />
  </div>;
}

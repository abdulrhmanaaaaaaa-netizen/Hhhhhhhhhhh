import assert from "node:assert/strict";
import { onRequest } from "./functions/api/ai.js";

const originalFetch = globalThis.fetch;
const calls = [];
const lesson = {
  title: "الخلية",
  subject: "العلوم",
  description: "درس عن الخلية",
  image_description: "رسم تعليمي لخلية",
  explanation: "الخلية وحدة بناء الكائنات الحية.",
  summary: "الخلية وحدة بناء الحياة.",
  key_points: ["النواة"],
  terms: [{ term: "خلية", definition: "وحدة بناء الحياة" }],
  concept_map: { root: "الخلية", branches: [] },
  questions: [{ id: "q1", type: "short", question: "ما الخلية؟", answer: "وحدة بناء الحياة" }],
};

globalThis.fetch = async (url, options = {}) => {
  const target = String(url);
  if (target.endsWith("/auth/v1/user")) {
    return new Response(JSON.stringify({ id: "student-test" }), { status: 200 });
  }
  calls.push({ target, options });
  assert.match(String(options.headers?.Authorization || ""), /^Bearer .+/);
  if (target.endsWith("/api/v1/ai/image-analysis-tool")) {
    return new Response(JSON.stringify({ success: true, reply: "تظهر صورة تعليمية لخلية." }), { status: 200 });
  }
  if (target.endsWith("/api/v1/ai/gemini")) {
    return new Response(JSON.stringify({ success: true, response: JSON.stringify(lesson) }), { status: 200 });
  }
  throw new Error(`مزود غير متوقع: ${target}`);
};

try {
  const health = await onRequest({
    request: new Request("https://fahem.example/api/ai?task=health"),
    env: {},
  });
  const healthData = await health.json();
  assert.equal(health.status, 200);
  assert.equal(healthData.noxConfigured, true);

  const form = new FormData();
  form.append("subject", "العلوم");
  form.append("image", new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], { type: "image/png" }), "lesson.png");
  const response = await onRequest({
    request: new Request("https://fahem.example/api/ai?task=analyze", {
      method: "POST",
      headers: { Authorization: "Bearer test-token" },
      body: form,
    }),
    env: {},
  });
  const data = await response.json();
  assert.equal(response.status, 200, JSON.stringify(data));
  assert.equal(data.data.title, "الخلية");
  assert.deepEqual(calls.map((item) => item.target.split("/").at(-1)), ["image-analysis-tool", "gemini"]);
  console.log("نجح اختبار Cloudflare Pages: استخدام المفتاح من ملف الوظيفة وتنفيذ تحليل الصورة ثم توليد الدرس.");
} finally {
  globalThis.fetch = originalFetch;
}

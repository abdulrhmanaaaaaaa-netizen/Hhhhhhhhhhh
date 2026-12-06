const TECHNICAL_JSON_ERROR = /(?:SyntaxError|JSON(?:\.parse)?|Unexpected token|Unexpected end|Expected.*(?:property|JSON)|after property value in JSON|position\s+\d+|line\s+\d+\s+column\s+\d+)/i;

function errorMessage(data) {
  if (typeof data?.error === "string") return data.error;
  if (typeof data?.error?.message === "string") return data.error.message;
  if (typeof data?.error_description === "string") return data.error_description;
  if (typeof data?.msg === "string") return data.msg;
  if (typeof data?.message === "string") return data.message;
  return "";
}

export async function readServiceJson(response, fallback = "تعذّر إتمام العملية الآن. حاول مرة أخرى.") {
  let raw = "";
  try { raw = await response.text(); }
  catch { throw new Error(fallback); }

  let data;
  try { data = raw.trim() ? JSON.parse(raw) : {}; }
  catch {
    const status = response.status ? ` (${response.status})` : "";
    throw new Error(`${fallback}${status}`);
  }

  if (!response.ok) {
    const message = errorMessage(data);
    if (!message || TECHNICAL_JSON_ERROR.test(message)) {
      const status = response.status ? ` (${response.status})` : "";
      throw new Error(`${fallback}${status}`);
    }
    throw new Error(message);
  }

  return data;
}

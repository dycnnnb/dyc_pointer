const DEFAULT_TIMEOUT_MS = 5000;

async function jsonRequest(path, body, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      ...(body === undefined ? {} : {
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify(body),
      }),
      signal: controller.signal,
      cache: "no-store",
    });
    let data;
    try {
      data = await response.json();
    } catch (error) {
      if (error.name === "AbortError") throw error;
      throw new Error("invalid_response");
    }
    if (!response.ok) throw new Error(data?.error || "request_failed");
    return data;
  } catch (error) {
    if (error.name === "AbortError") throw new Error("aborted");
    if (error instanceof TypeError) throw new Error("backend_unavailable");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export const anywhereApi = Object.freeze({
  capabilities: () => jsonRequest("/api/v1/capabilities"),
  checkAssets: (provider, timeout) => jsonRequest("/api/v1/assets/check", {provider}, timeout),
  diagnostics: (runs, timeout) => jsonRequest("/api/v1/diagnostics", {runs}, timeout),
  submitTask: (task, timeout) => jsonRequest("/api/v1/tasks", task, timeout),
});

export async function verifyTaskResult(result, {instruction, mode, execution}) {
  if (result?.execution !== execution || result?.mode !== mode || result?.simulation_only !== true ||
      !["pass", "fail", "unknown"].includes(result?.status) || !Array.isArray(result?.nodes)) {
    throw new Error("invalid_response");
  }
  if (result.status !== "pass") return result;
  if (typeof result.verified_text_sha256 !== "string") throw new Error("invalid_response");
  const bytes = new TextEncoder().encode(instruction);
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (byte) => byte.toString(16).padStart(2, "0")).join("");
  if (digest !== result.verified_text_sha256) throw new Error("verification_mismatch");
  return result;
}

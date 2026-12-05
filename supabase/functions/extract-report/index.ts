// Reads lab values from an uploaded report using Claude, and returns them to the app.
// Nothing is stored: the file passes through to the Anthropic API and the result goes back to the user.
// Only signed-in users on the family list (allowed_emails) can call it, with a daily limit.
import { createClient } from "npm:@supabase/supabase-js@2";

const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY");
const MODEL = Deno.env.get("CLAUDE_MODEL") ?? "claude-haiku-5-5";
// If the cheaper model finds nothing (e.g. a hard-to-read photo), try once more with the stronger one.
const FALLBACK_MODEL = Deno.env.get("CLAUDE_FALLBACK_MODEL") ?? "claude-sonnet-5-5";
const DAILY_LIMIT = Number(Deno.env.get("DAILY_LIMIT") ?? "25");
const MAX_BYTES = 30 * 1024 * 1024;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const TOOL = {
  name: "record_lab_results",
  description: "Record every lab test result found in the report.",
  input_schema: {
    type: "object",
    properties: {
      report_date: { type: ["string", "null"], description: "Sample collection date (or report date if collection date absent), YYYY-MM-DD" },
      report_time: { type: ["string", "null"], description: "Sample collection time if printed (else report time), 24-hour HH:MM. Null if no time is printed." },
      lab_name: { type: ["string", "null"], description: "Hospital or laboratory name as printed" },
      patient_name: { type: ["string", "null"] },
      notes: { type: ["string", "null"], description: "Short note on anything unclear (blurry, cut off, multiple dates). Null if none." },
      results: {
        type: "array",
        items: {
          type: "object",
          properties: {
            test_key: { type: ["string", "null"], description: "Matching key from the known test list, or null if none matches" },
            name_on_report: { type: "string" },
            value: { type: ["number", "null"], description: "Numeric result exactly as printed. Null if the result is text." },
            value_text: { type: ["string", "null"], description: "Original result text if not a plain number, e.g. 'Negative', '<0.5'" },
            unit: { type: ["string", "null"], description: "Unit exactly as printed, e.g. mg/dL, mmol/L, Lakhs/cumm" },
            ref_low: { type: ["number", "null"] },
            ref_high: { type: ["number", "null"] },
            ref_text: { type: ["string", "null"], description: "Reference range text as printed" },
            method: { type: ["string", "null"], description: "Test method if printed, e.g. CLIA, ECLIA, HPLC, Hexokinase" },
          },
          required: ["name_on_report", "value", "unit", "ref_low", "ref_high", "test_key"],
        },
      },
    },
    required: ["results", "report_date", "lab_name"],
  },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!ANTHROPIC_API_KEY) return json({ error: "The server is missing its AI key. Ask the app owner to add ANTHROPIC_API_KEY." }, 500);

  // --- who is calling? ---
  const auth = req.headers.get("Authorization") ?? "";
  const supa = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
  });
  const { data: { user } } = await supa.auth.getUser();
  if (!user?.email) return json({ error: "Please sign in again." }, 401);
  const email = user.email.toLowerCase();

  const { data: allowed } = await supa.from("allowed_emails").select("email").eq("email", email).maybeSingle();
  if (!allowed) return json({ error: "This account is not on the family list." }, 403);

  const since = new Date(Date.now() - 86400000).toISOString();
  const { count } = await supa.from("usage_log").select("id", { count: "exact", head: true }).eq("email", email).gte("created_at", since);
  if ((count ?? 0) >= DAILY_LIMIT) return json({ error: `Daily limit of ${DAILY_LIMIT} reports reached. Please try again tomorrow.` }, 429);

  // --- read the request ---
  let body: { files?: Array<{ kind: string; name?: string; media_type?: string; data: string }>; known_tests?: Array<{ key: string; name: string; aliases?: string }> };
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  const files = Array.isArray(body.files) ? body.files.slice(0, 30) : [];
  if (!files.length) return json({ error: "No file received." }, 400);
  const total = files.reduce((n, f) => n + (f.data?.length ?? 0), 0) * 0.75;
  if (total > MAX_BYTES) return json({ error: "Files are too large (over 30 MB together)." }, 413);

  const content: unknown[] = [];
  for (const f of files) {
    if (f.kind === "pdf") content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: f.data } });
    else if (f.kind === "image") content.push({ type: "image", source: { type: "base64", media_type: f.media_type ?? "image/jpeg", data: f.data } });
    else if (f.kind === "text") content.push({ type: "text", text: `Contents of file "${String(f.name ?? "").slice(0, 100)}":\n${String(f.data).slice(0, 200000)}` });
  }
  const known = (body.known_tests ?? []).slice(0, 200).map((t) => `${t.key}: ${t.name}${t.aliases ? " (" + t.aliases + ")" : ""}`).join("\n");
  content.push({
    type: "text",
    text: `These files are one medical laboratory report (possibly several pages or photos).
Extract EVERY test result into the record_lab_results tool.

Rules:
- Copy numbers, units and reference ranges exactly as printed. Never convert units or guess values.
- If a value is unreadable, skip it and mention it in notes.
- Map each test to a key from the list below when it clearly is the same test, otherwise test_key = null.
  Fasting vs post-meal (PP) vs random glucose must be distinguished. Absolute counts (e.g. "Absolute Neutrophil Count") are NOT the % differential keys.
- Reference range: put numbers in ref_low/ref_high (use null for a missing side, e.g. "< 200" → ref_low null, ref_high 200) and the printed text in ref_text.
  If the range differs by sex/age, choose the one that applies to this patient if stated.
- report_date: the sample collection date if printed, else the report date, as YYYY-MM-DD (dates in Indian reports are usually DD/MM/YYYY).
- report_time: the time on that same date, as 24-hour HH:MM (e.g. "08:45"), or null if no time is printed.
- lab_name: the hospital or laboratory that did the test (not the referring doctor or a collection centre address).
- Ignore text that is not a test result (doctor notes, interpretation paragraphs, ads).

Known tests:
${known}`,
  });

  // --- ask Claude ---
  // Some models don't accept a forced tool choice; for those, ask with "auto" and an instruction to use the tool.
  const ask = (model: string, forced = true) => fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model,
      max_tokens: 8000,
      system: "You extract lab results. Always respond by calling the record_lab_results tool exactly once.",
      tools: [TOOL],
      tool_choice: forced ? { type: "tool", name: TOOL.name } : { type: "auto" },
      messages: [{ role: "user", content }],
    }),
  });
  const errMsg = (status: number, t: string) => status === 401 ? "The AI key is invalid. Ask the app owner to check it."
    : status === 429 || status === 529 ? "The AI service is busy. Please try again in a minute."
    : status === 400 && t.includes("credit") ? "The AI account has run out of credit. Ask the app owner to top up."
    : "Could not read the report. Try a clearer photo or a PDF.";

  let tool: { input?: { results?: unknown[] } } | undefined;
  for (const model of MODEL === FALLBACK_MODEL ? [MODEL] : [MODEL, FALLBACK_MODEL]) {
    let ai = await ask(model);
    if (ai.status === 400) {
      const t0 = await ai.clone().text();
      if (t0.includes("tool_choice")) ai = await ask(model, false);
    }
    if (!ai.ok) {
      const t = await ai.text();
      if (t.includes("password protected")) return json({ error: "This PDF is password-protected. Update the app and enter the PDF password." }, 422);
      console.error("Anthropic error", model, ai.status, t.slice(0, 500));
      if (ai.status === 401 || ai.status === 429 || ai.status === 529 || t.includes("credit")) return json({ error: errMsg(ai.status, t) }, 502);
      continue;
    }
    const out = await ai.json();
    tool = (out.content ?? []).find((c: { type: string }) => c.type === "tool_use");
    if (tool?.input?.results?.length) break;
  }
  if (!tool?.input?.results?.length) return json({ error: "No results could be read from this report. Try a clearer photo or a PDF." }, 422);

  await supa.from("usage_log").insert({ email });
  return json(tool.input);
});

import {adminRequest} from '../../../server/admin-http';
import {noticeRequest} from '../../../server/notice-http';
import {briefingRequest} from '../../../server/briefing-http';
import {dataRequestHttp} from '../../../server/data-request-http';
import {suggestDataRequests} from '../../../engines/data-requests';
import {MONTHLY_LIMIT,budgetKrw,accountingKrwPerUsd,openAIChat,openAIKey,OPENAI_MODEL} from '../../../server/openai-chat';
import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkedChatStream } from "../../../server/checked-chat-stream";
import {calculateAutomaticScore} from "../../../engines/automatic-score";
import {automaticScoreVersion} from "../../../engines/score-input";
import {assessExtended} from "../../../engines/extended-assessment";
import {extendedVersion} from "../../../engines/extended-input";
import { REPRESENTATIVE_RISK_RULE_VERSION } from "../../../engines/representative-risk";
import { guidedReply } from "../../../engines/guided-conversation";
import { TrainingEntry } from "../../../engines/training";
import { readTraining } from "../../../server/training-store";
import { buildConsultationKnowledge, CONSULTATION_KNOWLEDGE_VERSION } from "../../../server/consultation-knowledge";
import {
  Answers,
  DOCUMENT_VERSION,
  ensureEndsWithFollowUpQuestion,
  extractAnswersFromText,
  formatHumanFollowUpQuestion,
  freeDiagnosis,
  nextQuestion,
  POLICY_REFERENCES,
  PREFERENCE_REFERENCES,
  referenceReply,
  conversationReply,
  searchQuestions,
  summarizeKnownFacts,
} from "../../../engines/document-advisor";
import { containsForbiddenCompliancePhrase } from "../../../engines/diagnostic-engine";
import {
  buildEvolutionPromptContext,
  evolveFromUserMessage,
  INITIAL_EVOLUTION_STATE,
  JeongchaegiEvolutionState,
} from "../../../engines/self-learning";

interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, x-goog-api-key",
  "Access-Control-Allow-Private-Network": "true",
};

const OLLAMA_BASE_URL =
  process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "qwen2.5:7b";

export async function OPTIONS(req: NextRequest) {
  if(req.nextUrl.searchParams.get('resource')==='data-requests')return dataRequestHttp(req);
  if(req.nextUrl.searchParams.get('resource')==='admin')return adminRequest(req);
  if(req.nextUrl.searchParams.get('resource')==='notices')return noticeRequest(req);
  if(req.nextUrl.searchParams.get('resource')==='briefings')return briefingRequest(req);
  return new NextResponse(null, { status: 204, headers: process.env.NODE_ENV === "development" ? CORS_HEADERS : {} });
}

function jsonWithCors(payload: Record<string, unknown>, status = 200) {
  return NextResponse.json(payload, { status, headers: process.env.NODE_ENV === "development" ? CORS_HEADERS : {} });
}

async function checkOllamaStatus(): Promise<{
  available: boolean;
  model: string;
  models: string[];
}> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(`${OLLAMA_BASE_URL}/api/tags`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return { available: false, model: OLLAMA_MODEL, models: [] };
    const data = await res.json();
    const names: string[] = Array.isArray(data?.models)
      ? data.models.map((m: { name?: string }) => String(m?.name ?? ""))
      : [];
    return {
      available: names.includes(OLLAMA_MODEL),
      model: OLLAMA_MODEL,
      models: names,
    };
  } catch {
    return { available: false, model: OLLAMA_MODEL, models: [] };
  }
}

function resolveGeminiConfig(clientKey?: string): {
  apiKey: string | null;
  baseUrl: string;
  model: string;
} {
  if (clientKey && clientKey.trim().startsWith("AIza")) {
    return {
      apiKey: clientKey.trim(),
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      model: "gemini-2.5-flash",
    };
  }

  const model = process.env.GEMINI_MODEL || "gemini-3-flash-preview";

  if (process.env.GEMINI_API_KEY) {
    return {
      apiKey: process.env.GEMINI_API_KEY,
      baseUrl:
        process.env.GEMINI_BASE_URL ||
        "https://generativelanguage.googleapis.com/v1beta",
      model,
    };
  }

  let gskKey = process.env.GSK_API_KEY || null;
  let gskBase = "https://www.genspark.ai";

  if (!gskKey && (process.env.GSK_CONFIG || process.env.NODE_ENV === "development")) {
    try {
      const cfgPath =
        process.env.GSK_CONFIG ||
        path.join(os.homedir(), ".genspark-tool-cli", "config.json");
      if (fs.existsSync(cfgPath)) {
        const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
        if (parsed.apiKey) gskKey = parsed.apiKey;
        if (parsed.baseUrl) gskBase = String(parsed.baseUrl).replace(/\/$/, "");
      }
    } catch {
      // Ignore config read error
    }
  }

  return {
    apiKey: gskKey,
    baseUrl:
      process.env.GEMINI_BASE_URL || `${gskBase}/api/llm_proxy/gemini/v1beta`,
    model,
  };
}

export async function GET(req: NextRequest) {
  if(req.nextUrl.searchParams.get('resource')==='data-requests')return dataRequestHttp(req);
  if(req.nextUrl.searchParams.get('resource')==='admin')return adminRequest(req);
  if(req.nextUrl.searchParams.get('resource')==='notices')return noticeRequest(req);
  if(req.nextUrl.searchParams.get('resource')==='briefings')return briefingRequest(req);
  const ollama = await checkOllamaStatus();
  if(openAIKey())return jsonWithCors({knowledgeVersion:CONSULTATION_KNOWLEDGE_VERSION,riskVersion:REPRESENTATIVE_RISK_RULE_VERSION,scoreVersion:automaticScoreVersion,extendedVersion,connected:false,configured:true,provider:"openai",model:OPENAI_MODEL,budgetUsd:MONTHLY_LIMIT/1_000_000,budgetKrw,accountingKrwPerUsd,verification:"requires-live-request"});
  const gemini = resolveGeminiConfig();
  return jsonWithCors({
    scoreVersion: automaticScoreVersion,
    extendedVersion,
    riskVersion: REPRESENTATIVE_RISK_RULE_VERSION,
    knowledgeVersion: CONSULTATION_KNOWLEDGE_VERSION,
    connected: ollama.available || Boolean(gemini.apiKey),
    provider: ollama.available ? "ollama" : gemini.apiKey ? "gemini" : "rule-fallback",
    model: ollama.available ? ollama.model : gemini.apiKey ? gemini.model : null,
    ollamaAvailable: ollama.available,
    ollamaModel: ollama.model,
    ollamaModels: ollama.models,
    geminiAvailable: Boolean(gemini.apiKey),
    geminiModel: gemini.model,
  });
}

function cleanHumanSpeech(text: string): string {
  let cleaned = text
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/\*\*/g, "")
    .replace(/^#+\s+/gm, "")
    .trim();

  if (containsForbiddenCompliancePhrase(cleaned)) {
    cleaned = cleaned
      .replace(/\d+\s*%\s*승인/g, "심사 요건 충족 여부 검토")
      .replace(/승인\s*확률\s*\d+\s*%?/g, "사전 검토 가능성")
      .replace(/100\s*%\s*보장/g, "사전 검토 안내")
      .replace(/무조건\s*승인/g, "심사 기준에 따른 검토")
      .replace(/확정\s*승인/g, "기관 심사 후 결정");
  }
  return cleaned;
}

async function callOllamaChat(params: {
  model: string;
  systemInstruction: string;
  history: ChatTurn[];
  message: string;
  stream?: boolean;
}): Promise<string | Response | null> {
  const { model, systemInstruction, history, message } = params;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 110000);

  try {
    const res = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: params.stream === true,
        think: false,
        keep_alive: "30m",
        options: {
          num_ctx: 4096,
          temperature: 0.55,
          num_predict: 320,
        },
        messages: [
          { role: "system", content: systemInstruction },
          ...history.map((t) => ({
            role: t.role === "assistant" ? "assistant" : "user",
            content: String(t.text ?? "").slice(0, 1200),
          })),
          { role: "user", content: message.slice(0, 1500) },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) { clearTimeout(timeout); return null; }
    if (params.stream && res.body) return new Response(checkedChatStream(res.body, cleanHumanSpeech, () => { clearTimeout(timeout); controller.abort(); }), { headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store", "X-Accel-Buffering": "no", "X-Chat-Model": model } });
    const data = await res.json();
    clearTimeout(timeout);
    const content = String(data?.message?.content ?? "").trim();
    return content || null;
  } catch {
    clearTimeout(timeout);
    return null;
  }
}

async function callGeminiChat(params: {
  apiKey: string;
  baseUrl: string;
  model: string;
  systemInstruction: string;
  history: ChatTurn[];
  message: string;
}): Promise<string | null> {
  const { apiKey, baseUrl, model, systemInstruction, history, message } = params;
  try {
    const contents = [
      ...history.map((turn) => ({
        role: turn.role === "assistant" ? "model" : "user",
        parts: [{ text: String(turn.text ?? "").slice(0, 1200) }],
      })),
      {
        role: "user",
        parts: [{ text: message.slice(0, 1500) }],
      },
    ];

    const endpoint = `${baseUrl.replace(/\/$/, "")}/models/${model}:generateContent`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemInstruction }],
        },
        contents,
        generationConfig: {
          num_ctx: 4096,
          temperature: 0.55,
          maxOutputTokens: 420,
        },
      }),
    });

    if (!response.ok) return null;
    const data = await response.json();
    const rawReply =
      data?.candidates?.[0]?.content?.parts
        ?.map((p: { text?: string }) => p?.text ?? "")
        .join("")
        .trim() || null;
    return rawReply;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  if(req.nextUrl.searchParams.get('resource')==='data-requests')return dataRequestHttp(req);
  if(req.nextUrl.searchParams.get('resource')==='admin')return adminRequest(req);
  if(req.nextUrl.searchParams.get('resource')==='notices')return noticeRequest(req);
  if(req.nextUrl.searchParams.get('resource')==='briefings')return briefingRequest(req);
  if (process.env.NODE_ENV === "production") {
    const origin = req.headers.get("origin");
    if (origin && origin !== req.nextUrl.origin && origin !== `${req.nextUrl.protocol}//${req.headers.get("host")}`) {
      return NextResponse.json({ error: "사이트에서 상담을 시작해 주세요." }, { status: 403 });
    }
    if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return NextResponse.json({ error: "JSON 요청이 필요합니다." }, { status: 415 });
    }
  }
  try {
    // Bound both content-length and streamed bodies before decoding financial/evidence input.
    if(Number(req.headers.get('content-length')||0)>196608)return jsonWithCors({error:'요청 자료가 너무 큽니다.'},413);
    if(!req.body)return jsonWithCors({error:'입력 자료가 없습니다.'},400);
    const reader=req.body.getReader();const chunks:Uint8Array[]=[];let bytes=0;
    for(;;){const {value,done}=await reader.read();if(done)break;bytes+=value.length;if(bytes>196608){await reader.cancel();return jsonWithCors({error:'요청 자료가 너무 큽니다.'},413);}chunks.push(value);}
    let body;
    try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return jsonWithCors({error:'JSON 입력을 확인하세요.'},400);}
    if(body?.kind==='extended_assessment'){
      try{
        const result=assessExtended(body.input);const response=jsonWithCors({result});response.headers.set('Cache-Control','no-store');response.headers.set('X-Content-Type-Options','nosniff');return response;
      }catch(e){return jsonWithCors({error:e instanceof Error?e.message:'유형·기관·증빙 입력을 확인하세요.'},400);}
    }
    if(body?.kind==="calculate_score"){
      try {
        if(JSON.stringify(body.input??null).length>32000)return jsonWithCors({error:"산정 자료가 너무 큽니다."},413);
        // Deterministic FDSS calculation. Never send financial inputs to an LLM or training store.
        const result=calculateAutomaticScore(body.input);
        const response=jsonWithCors({result});
        response.headers.set("Cache-Control","no-store");
        response.headers.set("X-Content-Type-Options","nosniff");
        return response;
      }catch(e){return jsonWithCors({error:e instanceof Error?e.message:"산정 입력을 확인하세요."},400);}
    }
    const message = String(body?.message ?? "").trim();
    const history: ChatTurn[] = Array.isArray(body?.history)
      ? body.history.slice(-8)
      : [];
    const rawAnswers: Answers =
      body?.answers && typeof body.answers === "object" ? body.answers : {};
    // 대화 히스토리와 이번 메시지에서 파악된 기업 조건을 자동으로 누적 추출
    const answers = extractAnswersFromText(rawAnswers, message, history.at(-1)?.text);

    const clientApiKey =
      typeof body?.clientApiKey === "string" ? body.clientApiKey : undefined;
    const preferredEngine: "ollama" | "gemini" =
      body?.engine === "gemini" ? "gemini" : "ollama";

    if (!message) {
      return jsonWithCors({ error: "질문 내용을 입력해 주세요." }, 400);
    }

    // Shared instructions come only from authenticated administrator writes on this server.
    // Read each turn so an applied change takes effect without restarting the chat service.
    let serverTraining: TrainingEntry[] = [];
    try { serverTraining = readTraining().entries; } catch { /* Keep base consultation available. */ }
    const knowledgeMessage = message.split("\n[바름이 상담 진행 정보]")[0];
    const administratorContext = buildConsultationKnowledge(serverTraining, knowledgeMessage, history);

    if (openAIKey()) {
      try {
        const prompt = "당신은 바른자금의 AI 상담 도우미 바름이입니다. 쉬운 한국어 존댓말로 2~4문장만 답하세요. 상황에 맞는 짧은 공감은 필요할 때만 하고 감사 인사나 직전 표현을 반복하지 마세요. 돈 대신 자금이라고 하세요. 사용자의 질문에 먼저 답하고 필요한 질문은 한 가지씩만 하세요. 이미 답한 사실은 다시 묻지 마세요. 짧은 답은 직전 질문의 맥락으로 이해하되 애매하면 한 가지만 확인하세요. 승인·금액·금리·기관 자격을 보장하거나 만들어내지 마세요. 점수와 자금 판단은 별도의 진단 체계가 담당하며 당신은 설명을 돕습니다. 어려운 영어·약어·내부 시스템 명칭은 말하지 마세요. 확인되지 않은 자격은 확인이 필요하다고 안내하세요.\n" + administratorContext + "\n확인된 기업정보: " + summarizeKnownFacts(answers).slice(0,1200) + "\n기본 상담 안내(최신 기준과 충돌하면 최신 기준 우선): " + referenceReply(message,answers,history).text.slice(0,1200);
        const reply=await openAIChat(prompt,history,message);
        return jsonWithCors({text:cleanHumanSpeech(reply),dataRequests:suggestDataRequests(knowledgeMessage,reply,administratorContext.includes("[비공개 검색 참고자료]")),provider:"openai",model:OPENAI_MODEL,source:"OpenAI · "+OPENAI_MODEL,updatedAnswers:answers,links:[],...(body.mode==="interview"?{mode:"interview"}:{})});
      } catch(e) {
        const limited=e instanceof Error&&e.message==='MONTHLY_BUDGET';
        return jsonWithCors({provider:"openai",model:OPENAI_MODEL,error:limited?"이번 달 AI 상담 예산에 도달했어요. 추가 유료 호출은 중단됐습니다.":"AI 상담 연결을 확인 중이에요. 잠시 후 다시 시도해 주세요.",code:limited?"MONTHLY_BUDGET":"OPENAI_UNAVAILABLE"},limited?429:503);
      }
    }
    if (body.mode === "interview") {
      const question = formatHumanFollowUpQuestion(rawAnswers);
      const lead = await callOllamaChat({
        model: OLLAMA_MODEL, history: history.slice(-3), message,
        systemInstruction: "한국어 자금 상담 중입니다. 금전을 가리킬 때는 자금이라고 표현하세요. 사용자가 방금 말한 상황에 맞춰 짧고 다정한 존댓말 한 문장으로 답하세요. 상투적인 감사 인사나 직전에 쓴 표현은 생략하세요. 질문이나 추천은 쓰지 마세요. 직전 질문을 다시 묻지 마세요.\n" + administratorContext + "\n확인된 상황: " + summarizeKnownFacts(rawAnswers),
      });
      if (typeof lead === "string" && lead.trim()) return jsonWithCors({ mode: "interview", provider: "ollama", model: OLLAMA_MODEL,
        source: "Ollama (" + OLLAMA_MODEL + ")", text: guidedReply(lead,rawAnswers,history.filter(t=>t.role==="assistant").map(t=>t.text)) });
      return jsonWithCors({ mode: "interview", provider: "rule-fallback" });
    }

    // Personal memory remains per browser; only authenticated published knowledge is shared.
    const baseEvoState: JeongchaegiEvolutionState =
      body?.evolutionState && typeof body.evolutionState === "object"
        ? body.evolutionState
        : INITIAL_EVOLUTION_STATE;
    const { nextState: evolvedState, newlyLearned } = body?.evolutionState
      ? { nextState: baseEvoState, newlyLearned: null }
      : evolveFromUserMessage(baseEvoState, message);

    // 가벼운 인사말("안녕하세요", "반갑습니다", "계세요?" 등)은 진짜 사람처럼 한 말풍선으로 다정하게 인사 응답
    const compactMsg = message.replace(/[!?.~,\s]/g, "");
    const isCasualGreeting =
      /^(안녕하세요|안녕|반갑습니다|반가워요|여보세요|계세요|저기요|하이|선생님|상담사님|바름이님|바름아)$/.test(
        compactMsg
      );

    if (isCasualGreeting) {
      return jsonWithCors({
        text: `네, 안녕하세요 대표님! 반갑습니다 😊 무엇을 도와드릴까요? 요즘 사업하시면서 자금 쪽으로 어떤 고민이 있으신지 편하게 말씀해 주세요~`,
        source: "바름이 상담 가이드",
        coreId: null,
        links: [],
        isGreeting: true,
        updatedAnswers: answers,
        evolutionState: evolvedState,
        newlyLearned,
        provider: "rule-fallback",
      });
    }

    const conversational = conversationReply(message, answers, history);
    if (conversational) return jsonWithCors({ text: conversational, source: "바름이 상담", links: [], updatedAnswers: answers, evolutionState: evolvedState, provider: "rule-fallback" });
    const fallback = referenceReply(message, answers, history);
    const hits = searchQuestions(message);
    const diag = freeDiagnosis(answers);
    const upcomingQ = nextQuestion(answers);
    const knownSummary = summarizeKnownFacts(answers);

    const matchedContext = hits.slice(0, 2)
      .map(
        ({ core }) =>
          `- 관련 주제(${core.category}): "${core.question}" / 핵심 포인트: ${core.intent} / 다음에 물어볼 만한 질문: ${core.nextQuestion} / 관련기관: ${core.institutions}`
      )
      .join("\n");

    const ruleSummary = fallback.references
      .map((r) => `- ${r.institution}(${r.subject}): ${r.criteria}`)
      .join("\n");

    const prefSummary = PREFERENCE_REFERENCES.filter(p => message.includes(p.name)).slice(0, 3)
      .map((p) => `- ${p.name}: ${p.condition} (${p.caution})`)
      .join("\n");

    const isFirstTurn = history.length === 0;

    const systemInstruction = [
      "금전을 가리킬 때는 자금이라고 표현하세요. 당신은 정책자금 상담을 돕는 AI 도우미 '바름이'입니다. 첫 문장에서 방금 들은 구체적인 사정이나 걱정을 짧게 받아 주세요. 감정을 단정하지 말고 질문에 답한 뒤 필요한 한 가지만 물어보세요. 실제 사람이나 특정 경력의 전문가라고 주장하지 마세요.",
      "쉬운 일상말로 짧게 답하세요. 질문은 한 번에 한 가지 사실만 물으세요. 업종과 규모처럼 두 가지를 합쳐 묻지 마세요. 직전 질문을 기준으로 짧은 답의 뜻을 이해하고, 사용자가 정정한 사실을 우선하세요. 용어를 되묻거나 화제를 바꾸면 지금 요청한 내용을 먼저 답하세요. 공감을 위한 감탄사나 마무리 질문은 반복하지 마세요.",
      buildEvolutionPromptContext(evolvedState),
      administratorContext,
      "",
      "[전문가로서 지켜야 할 사실 원칙]",
      "- '90% 승인', '무조건 승인', '확정 금액' 같은 단정 표현은 쓰지 마세요.",
      "- 다른 사업체를 더 운영하시더라도 그쪽 대출을 우리 회사 부채에 단순 합산하지 않고 기관별로 따로 본다고 안심시켜 드리세요.",
      "- 여성기업·특허·연구소 같은 우대는 확인서 유효기간과 신청할 공고의 인정 조건을 같이 봐야 실제 혜택이 적용된다고 설명하세요.",
      "- 체납이나 연체의 취급은 기관과 공고별로 다르므로 예외나 지원 가능 여부를 단정하지 마세요.",
      "",
      `[지금까지 대화로 알게 된 대표님 이야기 (이미 들은 건 다시 묻지 마세요)]`,
      `- 파악된 내용: ${knownSummary}`,
      `- 현재 방향: ${diag.status} (${diag.direction})`,
      upcomingQ
        ? `- 대화 끝에 부드럽게 물어볼 다음 이야기 주제: "${upcomingQ.text}" (이 문장을 그대로 읽지 말고, 사람처럼 다정한 말투로 풀어서 물어보세요!)`
        : "- 기본 정보는 다 들었으니 대표님께 가장 잘 맞는 방향을 따뜻하게 정리해 드리고 더 궁금한 점이 있는지 여쭤보세요.",
      "",
      "[참고할 정책 지식]",
      matchedContext || "- 대표님 상황에 맞춰 업종·매출·자금 용도를 편하게 여쭤보세요.",
      ruleSummary,
      prefSummary,
    ].join("\n");

    // 1. Ollama (gemma4:latest) 우선 호출
    if (preferredEngine === "ollama") {
      const ollamaStatus = await checkOllamaStatus();
      if (ollamaStatus.available) {
        const ollamaReply = await callOllamaChat({
          model: ollamaStatus.model,
          systemInstruction,
          history,
          message,
          stream: body.stream === true,
        });
        if (ollamaReply instanceof Response) return ollamaReply;
        if (ollamaReply) {
          const cleanReply = ensureEndsWithFollowUpQuestion(
            cleanHumanSpeech(ollamaReply),
            answers
          );
          return jsonWithCors({
            text: cleanReply,
            source: `Ollama (${ollamaStatus.model})`,
            coreId: fallback.coreId,
            links: fallback.references,
            updatedAnswers: answers,
            evolutionState: evolvedState,
            newlyLearned,
            provider: "ollama",
            model: ollamaStatus.model,
          });
        }
      }
    }

    // 2. Gemini 호출
    const gemini = resolveGeminiConfig(clientApiKey);
    if (gemini.apiKey) {
      const geminiReply = await callGeminiChat({
        apiKey: gemini.apiKey,
        baseUrl: gemini.baseUrl,
        model: gemini.model,
        systemInstruction,
        history,
        message,
      });
      if (geminiReply) {
        const cleanReply = ensureEndsWithFollowUpQuestion(
          cleanHumanSpeech(geminiReply),
          answers
        );
        return jsonWithCors({
          text: cleanReply,
          source: `Gemini (${gemini.model})`,
          coreId: fallback.coreId,
          links: fallback.references,
          updatedAnswers: answers,
          evolutionState: evolvedState,
          newlyLearned,
          provider: "gemini",
          model: gemini.model,
        });
      }
    }

    // 3. 백업으로 Ollama 재시도
    if (preferredEngine === "gemini") {
      const ollamaStatus = await checkOllamaStatus();
      if (ollamaStatus.available) {
        const ollamaReply = await callOllamaChat({
          model: ollamaStatus.model,
          systemInstruction,
          history,
          message,
          stream: body.stream === true,
        });
        if (ollamaReply instanceof Response) return ollamaReply;
        if (ollamaReply) {
          const cleanReply = ensureEndsWithFollowUpQuestion(
            cleanHumanSpeech(ollamaReply),
            answers
          );
          return jsonWithCors({
            text: cleanReply,
            source: `Ollama (${ollamaStatus.model})`,
            coreId: fallback.coreId,
            links: fallback.references,
            updatedAnswers: answers,
            evolutionState: evolvedState,
            newlyLearned,
            provider: "ollama",
            model: ollamaStatus.model,
          });
        }
      }
    }

    return jsonWithCors({
      text: fallback.text,
      source: `바름이 상담 가이드 (${DOCUMENT_VERSION})`,
      coreId: fallback.coreId,
      links: fallback.references,
      updatedAnswers: answers,
      evolutionState: evolvedState,
      newlyLearned,
      provider: "rule-fallback",
    });
  } catch {
    const fallback = referenceReply("");
    return jsonWithCors({
      text: fallback.text,
      source: `바름이 상담 가이드`,
      coreId: null,
      links: [],
      provider: "rule-fallback",
    });
  }
}

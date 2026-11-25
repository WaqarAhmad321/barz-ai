export interface AiMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AiTextRequest {
  system: string;
  messages: readonly AiMessage[];
  maxOutputTokens: number;
}

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface AiTextResult {
  text: string;
  usage: AiUsage;
}

export interface AiClient {
  generateText(request: AiTextRequest): Promise<AiTextResult>;
}

import {
  RelayFailure,
  type AIProvider,
  type GenerateObjectInput,
  type GenerateTextInput,
  type ModelResult,
} from "@relay-ai/core";

export type ScriptedResponse =
  | { type: "text"; value: string; delayMs?: number }
  | { type: "object"; value: unknown; delayMs?: number }
  | {
      type: "failure";
      kind: RelayFailure["kind"];
      message: string;
      retryable?: boolean;
      delayMs?: number;
    };

export class ScriptedProvider implements AIProvider {
  readonly id: string;
  private cursor = 0;

  constructor(
    id: string,
    private readonly responses: readonly ScriptedResponse[],
  ) {
    this.id = id;
  }

  private async next<T>(model: string, signal?: AbortSignal): Promise<ModelResult<T>> {
    const response = this.responses[this.cursor++];
    if (!response) throw new Error(`No scripted response at index ${this.cursor - 1}`);
    if (response.delayMs) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, response.delayMs);
        signal?.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            reject(new DOMException("Aborted", "AbortError"));
          },
          { once: true },
        );
      });
    }
    if (response.type === "failure") {
      throw new RelayFailure({
        kind: response.kind,
        retryable: response.retryable ?? true,
        message: response.message,
        provider: this.id,
        model,
      });
    }
    return {
      value: response.value as T,
      provider: this.id,
      model,
      usage: { inputTokens: 10, outputTokens: 5 },
      estimatedCost: 0,
    };
  }

  generateText(input: GenerateTextInput): Promise<ModelResult<string>> {
    return this.next<string>(input.model, input.signal);
  }

  generateObject<T>(input: GenerateObjectInput<T>): Promise<ModelResult<T>> {
    return this.next<T>(input.model, input.signal);
  }
}

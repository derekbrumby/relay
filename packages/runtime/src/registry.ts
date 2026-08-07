import type { AIProvider, AnyTask } from "@relay-ai/core";

export class TaskRegistry {
  private readonly tasks = new Map<string, AnyTask>();

  constructor(tasks: readonly AnyTask[] = []) {
    for (const definition of tasks) this.register(definition);
  }

  register(definition: AnyTask): this {
    const key = TaskRegistry.key(definition.id, definition.version);
    if (this.tasks.has(key)) throw new Error(`Task ${key} is already registered`);
    this.tasks.set(key, definition);
    return this;
  }

  get(id: string, version: string): AnyTask | undefined {
    return this.tasks.get(TaskRegistry.key(id, version));
  }

  values(): AnyTask[] {
    return [...this.tasks.values()];
  }

  static key(id: string, version: string): string {
    return `${id}@${version}`;
  }
}

export class ProviderRegistry {
  private readonly providers = new Map<string, AIProvider>();

  constructor(providers: readonly AIProvider[] = []) {
    for (const provider of providers) this.register(provider);
  }

  register(provider: AIProvider): this {
    if (this.providers.has(provider.id))
      throw new Error(`Provider ${provider.id} is already registered`);
    this.providers.set(provider.id, provider);
    return this;
  }

  resolve(modelReference: string): { provider: AIProvider; model: string } {
    const slash = modelReference.indexOf("/");
    if (slash < 1 || slash === modelReference.length - 1) {
      throw new Error(`Model "${modelReference}" must use provider/model format`);
    }
    const providerId = modelReference.slice(0, slash);
    const model = modelReference.slice(slash + 1);
    const provider = this.providers.get(providerId);
    if (!provider) throw new Error(`No provider registered for "${providerId}"`);
    return { provider, model };
  }
}

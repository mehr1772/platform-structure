/**
 * API Key Pool with round-robin selection and automatic failover.
 * Reads comma-separated keys from `env.API_KEYS` (or `env.GEMINI_API_KEYS`).
 */

export class ApiKeyPool {
  constructor(rawKeys = "") {
    this.keys = String(rawKeys)
      .split(",")
      .map((k) => k.trim())
      .filter(Boolean);
    this.index = 0;
  }

  static fromEnv(env) {
    return new ApiKeyPool(env?.API_KEYS || env?.GEMINI_API_KEYS || "");
  }

  get size() {
    return this.keys.length;
  }

  nextKey() {
    if (this.keys.length === 0) {
      throw new Error("No API keys configured in API_KEYS.");
    }
    const key = this.keys[this.index % this.keys.length];
    this.index = (this.index + 1) % this.keys.length;
    return key;
  }

  /**
   * Executes `fn(apiKey)` and automatically rotates to the next key
   * if an error with retryable status (401, 403, 429, 5xx) occurs.
   */
  async withFailover(fn) {
    if (this.keys.length === 0) {
      throw new Error("No API keys configured in API_KEYS.");
    }
    let lastError;
    for (let attempt = 0; attempt < this.keys.length; attempt++) {
      const key = this.nextKey();
      try {
        return await fn(key);
      } catch (err) {
        lastError = err;
        const status = err?.status ?? err?.statusCode;
        const retryable = status == null || status === 401 || status === 403 || status === 429 || status >= 500;
        if (!retryable) {
          throw err;
        }
      }
    }
    throw lastError;
  }
}

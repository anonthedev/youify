import type { ProviderId } from "@/db/schema";
import { QuotaExceededError, RateLimitError } from "./types";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface FetchRetryOptions {
  provider: ProviderId;
  maxRetries?: number;
  maxInlineWaitSec?: number;
}

export async function fetchJsonWithRetry<T>(
  url: string,
  init: RequestInit,
  options: FetchRetryOptions
): Promise<T> {
  const maxRetries = options.maxRetries ?? 3;
  const maxInlineWaitSec = options.maxInlineWaitSec ?? 8;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const res = await fetch(url, { ...init, cache: "no-store" });

    if (res.ok) {
      if (res.status === 204) return undefined as T;
      return (await res.json()) as T;
    }

    const bodyText = await res.text().catch(() => "");

    // Detect YouTube quotaExceeded specifically so we fail fast instead of retrying endlessly
    if (
      res.status === 403 &&
      (bodyText.includes("quotaExceeded") ||
        bodyText.includes("dailyLimitExceeded"))
    ) {
      throw new QuotaExceededError(
        options.provider,
        `${options.provider} API daily quota exceeded. Try again after quota reset or rely on cached matches.`
      );
    }

    if (res.status === 429) {
      // Check Spotify's 2026 structured QUOTA_EXCEEDED reason
      if (bodyText.includes("QUOTA_EXCEEDED")) {
        throw new QuotaExceededError(
          options.provider,
          "Spotify developer account API quota exceeded."
        );
      }

      const retryHeader = res.headers.get("retry-after");
      const retryAfterSec = Math.max(1, Number(retryHeader ?? "2") || 2);

      if (retryAfterSec > maxInlineWaitSec || attempt === maxRetries) {
        throw new RateLimitError(options.provider, retryAfterSec);
      }

      await sleep(retryAfterSec * 1000 + 150);
      continue;
    }

    if (res.status >= 500 && attempt < maxRetries) {
      await sleep(400 * Math.pow(2, attempt));
      continue;
    }

    throw new Error(
      `${options.provider} API error (HTTP ${res.status}): ${bodyText.slice(0, 300)}`
    );
  }

  throw new Error(`${options.provider} API request exhausted retries.`);
}

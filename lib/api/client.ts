import { supabase } from "@/lib/supabase/client";
import { API_BASE } from "@/lib/api/getApiUrl";

export class ApiClient {
  private async getAuthHeader(expectedUserId?: string): Promise<HeadersInit> {
    let session;
    try {
      const result = await supabase.auth.getSession();
      session = result.data.session;
    } catch {
      throw new Error("Unable to check authentication");
    }

    if (!session?.access_token) {
      throw new Error("No authentication token");
    }

    if (expectedUserId !== undefined && session.user?.id !== expectedUserId) {
      throw new Error("Account changed. Please try again.");
    }

    return {
      Authorization: `Bearer ${session.access_token}`,
      "Content-Type": "application/json",
    };
  }

  private async request<T>(
    method: "GET" | "POST" | "PUT" | "DELETE",
    endpoint: string,
    data?: unknown,
    expectedUserId?: string,
  ): Promise<T> {
    const headers = await this.getAuthHeader(expectedUserId);
    const controller = method === "POST" ? new AbortController() : undefined;
    // Some mobile response readers ignore abort after headers arrive.
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const deadline = controller && new Promise<never>((_, reject) => {
      timeout = setTimeout(() => {
        controller.abort();
        reject(new Error("Timeout"));
      }, 30000);
    });

    let status: number;
    try {
      const pending = fetch(`${API_BASE}${endpoint}`, {
        method,
        headers,
        body: JSON.stringify(data),
        signal: controller?.signal,
      });
      const response = await (deadline ? Promise.race([pending, deadline]) : pending);
      if (response.ok) {
        const body = response.json();
        return await (deadline ? Promise.race([body, deadline]) : body);
      }
      // Error bodies and status text may contain private server details.
      status = response.status;
    } catch {
      if (controller?.signal.aborted) {
        throw new Error("Request timed out after 30 seconds");
      }
      throw new Error("Unable to complete API request");
    } finally {
      if (timeout !== undefined) clearTimeout(timeout);
    }
    throw new Error(`API Error: ${status}`);
  }

  get<T>(endpoint: string): Promise<T> {
    return this.request<T>("GET", endpoint);
  }

  post<T>(endpoint: string, data?: unknown, expectedUserId?: string): Promise<T> {
    return this.request<T>("POST", endpoint, data, expectedUserId);
  }

  put<T>(endpoint: string, data?: unknown): Promise<T> {
    return this.request<T>("PUT", endpoint, data);
  }

  delete<T>(endpoint: string): Promise<T> {
    return this.request<T>("DELETE", endpoint);
  }
}

export const apiClient = new ApiClient();

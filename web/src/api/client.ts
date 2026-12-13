export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: 'CUSTOMER' | 'TELLER' | 'ADMIN' | 'AUDITOR';
  kycStatus: 'PENDING' | 'VERIFIED' | 'REJECTED';
}

export interface ApiError {
  error: {
    code: string;
    message: string;
    details?: any;
  };
}

class ApiClient {
  private getAccessToken(): string | null {
    return localStorage.getItem('accessToken');
  }

  private getRefreshToken(): string | null {
    return localStorage.getItem('refreshToken');
  }

  public setTokens(accessToken: string, refreshToken: string, user?: UserProfile) {
    localStorage.setItem('accessToken', accessToken);
    localStorage.setItem('refreshToken', refreshToken);
    if (user) {
      localStorage.setItem('currentUser', JSON.stringify(user));
    }
  }

  public clearTokens() {
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('currentUser');
  }

  public getCurrentUser(): UserProfile | null {
    const raw = localStorage.getItem('currentUser');
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  private async refreshAccessToken(): Promise<string | null> {
    const refreshToken = this.getRefreshToken();
    if (!refreshToken) return null;

    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });

      if (!res.ok) {
        this.clearTokens();
        return null;
      }

      const data = await res.json();
      const payload = data?.data || data;
      this.setTokens(payload.accessToken, payload.refreshToken, payload.user);
      return payload.accessToken;
    } catch {
      this.clearTokens();
      return null;
    }
  }

  public async request<T = any>(
    endpoint: string,
    options: RequestInit & { headers?: Record<string, string> } = {}
  ): Promise<T> {
    const url = endpoint.startsWith('http') ? endpoint : endpoint;
    const headers: Record<string, string> = { ...options.headers };

    let token = this.getAccessToken();
    if (token && !headers['Authorization']) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    if (!headers['Content-Type'] && !(options.body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
    }

    let res = await fetch(url, { ...options, headers });

    // Handle token expiration & retry once
    if (res.status === 401 && token) {
      const newToken = await this.refreshAccessToken();
      if (newToken) {
        headers['Authorization'] = `Bearer ${newToken}`;
        res = await fetch(url, { ...options, headers });
      } else {
        // Redirect to login if unauthenticated on protected routes
        if (!window.location.pathname.includes('/login')) {
          window.location.href = '/login';
        }
      }
    }

    const contentType = res.headers.get('content-type');
    const isJson = contentType && contentType.includes('application/json');

    if (!res.ok) {
      let errBody: any;
      try {
        errBody = isJson ? await res.json() : await res.text();
      } catch {
        errBody = { error: { message: res.statusText } };
      }
      const err = new Error(errBody?.error?.message || errBody?.message || `HTTP error ${res.status}`);
      (err as any).status = res.status;
      (err as any).data = errBody;
      throw err;
    }

    if (isJson) {
      return res.json() as Promise<T>;
    }
    return (await res.text()) as unknown as T;
  }

  public get<T = any>(endpoint: string, headers?: Record<string, string>) {
    return this.request<T>(endpoint, { method: 'GET', headers });
  }

  public post<T = any>(endpoint: string, body?: any, headers?: Record<string, string>) {
    return this.request<T>(endpoint, {
      method: 'POST',
      body: body instanceof FormData ? body : JSON.stringify(body),
      headers,
    });
  }

  public put<T = any>(endpoint: string, body?: any, headers?: Record<string, string>) {
    return this.request<T>(endpoint, {
      method: 'PUT',
      body: JSON.stringify(body),
      headers,
    });
  }

  public patch<T = any>(endpoint: string, body?: any, headers?: Record<string, string>) {
    return this.request<T>(endpoint, {
      method: 'PATCH',
      body: JSON.stringify(body),
      headers,
    });
  }

  public delete<T = any>(endpoint: string, headers?: Record<string, string>) {
    return this.request<T>(endpoint, { method: 'DELETE', headers });
  }
}

export const api = new ApiClient();

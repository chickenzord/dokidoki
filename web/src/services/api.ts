import {
  AuthStatus,
  HostInfo,
  Node,
  PingResponse,
  StackSummary,
  StackDetail,
  ContainerSummary,
  StackFile,
  StackFilesResponse,
  CreateStackRequest,
  ContainerComposeResponse,
  EnrichedContainerInspect,
  OperationResult,
  DockerNetwork,
  DockerVolume,
  DockerImage,
  PolicyRule,
  PolicyListResponse,
  PolicyReviewResult,
} from '../types';

export interface RequestOptions extends RequestInit {
  timeout?: number;
}

class ApiService {
  private activeEndpoint: string = '';
  private endpointChangeListeners: Array<(endpoint: string) => void> = [];
  private unauthorizedListeners: Array<() => void> = [];

  constructor() {
    // Check localStorage for saved endpoint
    const saved = localStorage.getItem('dokidoki_active_endpoint');
    if (saved) {
      this.activeEndpoint = saved;
    }
  }

  public onUnauthorized(listener: () => void): () => void {
    this.unauthorizedListeners.push(listener);
    return () => {
      this.unauthorizedListeners = this.unauthorizedListeners.filter(l => l !== listener);
    };
  }

  private notifyUnauthorized() {
    for (const listener of this.unauthorizedListeners) {
      try {
        listener();
      } catch (e) {
        console.error('Error in unauthorized listener:', e);
      }
    }
  }

  public getActiveEndpoint(): string {
    return this.activeEndpoint;
  }

  public setActiveEndpoint(endpoint: string) {
    // Normalize endpoint (trim trailing slash)
    const normalized = endpoint.replace(/\/+$/, '');
    this.activeEndpoint = normalized;
    if (normalized) {
      localStorage.setItem('dokidoki_active_endpoint', normalized);
    } else {
      localStorage.removeItem('dokidoki_active_endpoint');
    }
    this.notifyEndpointChange(normalized);
  }

  public onEndpointChange(listener: (endpoint: string) => void): () => void {
    this.endpointChangeListeners.push(listener);
    return () => {
      this.endpointChangeListeners = this.endpointChangeListeners.filter(l => l !== listener);
    };
  }

  private notifyEndpointChange(endpoint: string) {
    for (const listener of this.endpointChangeListeners) {
      try {
        listener(endpoint);
      } catch (e) {
        console.error('Error in endpoint change listener:', e);
      }
    }
  }

  private resolveUrl(path: string, customEndpoint?: string): string {
    const base = customEndpoint !== undefined ? customEndpoint : this.activeEndpoint;
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    if (!base) return cleanPath;

    // If base matches current browser origin, use relative path to avoid CORS / mixed-origin issues
    if (typeof window !== 'undefined' && (base === window.location.origin || base.replace(/\/+$/, '') === window.location.origin)) {
      return cleanPath;
    }

    return `${base}${cleanPath}`;
  }

  private async fetchWithTimeout(url: string, options?: RequestOptions): Promise<Response> {
    const timeout = options?.timeout ?? 5000;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    if (timeout > 0) {
      timer = setTimeout(() => {
        controller.abort(new DOMException(`Request timed out after ${timeout}ms`, 'TimeoutError'));
      }, timeout);
    }

    if (options?.signal) {
      if (options.signal.aborted) {
        controller.abort(options.signal.reason);
      } else {
        options.signal.addEventListener('abort', () => {
          controller.abort(options.signal?.reason);
        });
      }
    }

    try {
      return await fetch(url, {
        credentials: 'include',
        ...options,
        signal: controller.signal,
        headers: {
          'Accept': 'application/json',
          'X-Dokidoki-Client': 'web',
          ...(options?.headers || {}),
        },
      });
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  /**
   * Performs a fetch with transparent error handling and fallback to local endpoint
   * if a remote node is unreachable.
   */
  public async request<T>(path: string, options?: RequestOptions, customEndpoint?: string): Promise<T> {
    const url = this.resolveUrl(path, customEndpoint);

    try {
      const response = await this.fetchWithTimeout(url, options);

      if (!response.ok) {
        if (response.status === 401) {
          this.notifyUnauthorized();
        }
        const errorBody = await response.json().catch(() => null);
        const errorMsg = errorBody?.error || `HTTP ${response.status}: ${response.statusText}`;
        throw new Error(errorMsg);
      }

      return await response.json();
    } catch (err: any) {
      // If we failed against a remote custom endpoint, check if we should transparently fall back
      const isRemote = (customEndpoint !== undefined ? customEndpoint : this.activeEndpoint) !== '';
      if (isRemote && !customEndpoint) {
        console.warn(`Request to active remote node (${this.activeEndpoint}) failed: ${err.message}. Falling back to local node.`);
        const localUrl = this.resolveUrl(path, '');
        const localResp = await this.fetchWithTimeout(localUrl, options);
        if (!localResp.ok) {
          if (localResp.status === 401) {
            this.notifyUnauthorized();
          }
          throw new Error(`Fallback failed: HTTP ${localResp.status}`);
        }
        return await localResp.json();
      }
      throw err;
    }
  }

  public async ping(customEndpoint?: string, options?: RequestOptions): Promise<PingResponse> {
    try {
      return await this.request<PingResponse>('/api/v1/host/ping', { method: 'GET', ...options }, customEndpoint);
    } catch (err: any) {
      return { status: 'error', error: err.message };
    }
  }

  public async getHostInfo(customEndpoint?: string, options?: RequestOptions): Promise<HostInfo> {
    return this.request<HostInfo>('/api/v1/host', { method: 'GET', ...options }, customEndpoint);
  }

  public async getNodes(customEndpoint?: string, options?: RequestOptions): Promise<Node[]> {
    return this.request<Node[]>('/api/v1/nodes', { method: 'GET', ...options }, customEndpoint);
  }

  public async addNode(address: string, customEndpoint?: string, options?: RequestOptions): Promise<Node> {
    return this.request<Node>('/api/v1/nodes', {
      method: 'POST',
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options?.headers || {}),
      },
      body: JSON.stringify({ address }),
    }, customEndpoint);
  }

  public async deleteNode(id: string, customEndpoint?: string, options?: RequestOptions): Promise<{ status: string; message?: string }> {
    return this.request<{ status: string; message?: string }>(`/api/v1/nodes/${encodeURIComponent(id)}`, { method: 'DELETE', ...options }, customEndpoint);
  }

  public async getStacks(customEndpoint?: string, source?: string, options?: RequestOptions): Promise<StackSummary[]> {
    const query = source && source !== 'all' ? `?source=${encodeURIComponent(source)}` : '';
    return this.request<StackSummary[]>(`/api/v1/stacks${query}`, { method: 'GET', ...options }, customEndpoint);
  }

  public async getStack(name: string, customEndpoint?: string, options?: RequestOptions): Promise<StackDetail> {
    return this.request<StackDetail>(`/api/v1/stacks/${encodeURIComponent(name)}`, { method: 'GET', ...options }, customEndpoint);
  }

  public async getContainers(customEndpoint?: string, stack?: string, options?: RequestOptions): Promise<ContainerSummary[]> {
    const query = stack ? `?stack=${encodeURIComponent(stack)}` : '';
    return this.request<ContainerSummary[]>(`/api/v1/containers${query}`, { method: 'GET', ...options }, customEndpoint);
  }

  public async getContainer(id: string, customEndpoint?: string, options?: RequestOptions): Promise<ContainerSummary> {
    return this.request<ContainerSummary>(`/api/v1/containers/${encodeURIComponent(id)}`, { method: 'GET', ...options }, customEndpoint);
  }

  public async inspectContainer(id: string, customEndpoint?: string, options?: RequestOptions): Promise<EnrichedContainerInspect> {
    return this.request<EnrichedContainerInspect>(`/api/v1/containers/${encodeURIComponent(id)}`, { method: 'GET', ...options }, customEndpoint);
  }

  public async createStack(data: CreateStackRequest, customEndpoint?: string, options?: RequestOptions): Promise<StackSummary> {
    return this.request<StackSummary>('/api/v1/stacks', {
      method: 'POST',
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options?.headers || {}),
      },
      body: JSON.stringify(data),
      timeout: options?.timeout ?? 30000,
    }, customEndpoint);
  }

  public async updateStack(name: string, data: CreateStackRequest, customEndpoint?: string, options?: RequestOptions): Promise<StackSummary> {
    return this.request<StackSummary>(`/api/v1/stacks/${encodeURIComponent(name)}`, {
      method: 'PUT',
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options?.headers || {}),
      },
      body: JSON.stringify(data),
      timeout: options?.timeout ?? 30000,
    }, customEndpoint);
  }

  public async getStackFiles(name: string, read?: boolean, customEndpoint?: string, options?: RequestOptions): Promise<StackFilesResponse> {
    const query = read ? '?read=true' : '';
    return this.request<StackFilesResponse>(`/api/v1/stacks/${encodeURIComponent(name)}/files${query}`, { method: 'GET', ...options }, customEndpoint);
  }

  public async getStackFile(name: string, filename: string, customEndpoint?: string, options?: RequestOptions): Promise<StackFile> {
    return this.request<StackFile>(`/api/v1/stacks/${encodeURIComponent(name)}/files/${encodeURIComponent(filename)}`, { method: 'GET', ...options }, customEndpoint);
  }

  public async getContainerCompose(id: string, customEndpoint?: string, options?: RequestOptions): Promise<ContainerComposeResponse> {
    return this.request<ContainerComposeResponse>(`/api/v1/containers/${encodeURIComponent(id)}/compose`, { method: 'GET', ...options }, customEndpoint);
  }

  /**
   * Performs an operation that can stream output or return JSON.
   */
  public async streamOperation(
    path: string,
    onChunk?: (text: string) => void,
    customEndpoint?: string,
    dimensions?: { cols?: number; rows?: number }
  ): Promise<OperationResult> {
    const streamQuery = onChunk ? (path.includes('?') ? '&stream=true' : '?stream=true') : '';
    const dimQuery = dimensions?.cols && dimensions?.rows
      ? `&cols=${dimensions.cols}&rows=${dimensions.rows}`
      : '';
    const url = this.resolveUrl(`${path}${streamQuery}${dimQuery}`, customEndpoint);

    const response = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers: {
        Accept: onChunk ? 'text/plain' : 'application/json',
        'X-Dokidoki-Client': 'web',
      },
    });

    if (response.status === 401) {
      this.notifyUnauthorized();
    }

    if (!response.ok) {
      const errBody = await response.json().catch(() => null);
      throw new Error(errBody?.error || `HTTP ${response.status}: ${response.statusText}`);
    }

    if (onChunk && response.body) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let fullOutput = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        fullOutput += chunk;
        onChunk(chunk);
      }
      return {
        success: true,
        message: 'Operation completed successfully',
        output: fullOutput,
      };
    }

    return await response.json();
  }

  public async restartContainer(id: string, force = false, customEndpoint?: string): Promise<OperationResult> {
    const q = force ? '?force=true' : '';
    return this.request<OperationResult>(`/api/v1/containers/${encodeURIComponent(id)}/restart${q}`, { method: 'POST' }, customEndpoint);
  }

  public async startContainer(id: string, customEndpoint?: string): Promise<OperationResult> {
    return this.request<OperationResult>(`/api/v1/containers/${encodeURIComponent(id)}/start`, { method: 'POST' }, customEndpoint);
  }

  public async stopContainer(id: string, force = false, customEndpoint?: string): Promise<OperationResult> {
    const q = force ? '?force=true' : '';
    return this.request<OperationResult>(`/api/v1/containers/${encodeURIComponent(id)}/stop${q}`, { method: 'POST' }, customEndpoint);
  }

  public async pullContainer(
    id: string,
    onChunk?: (text: string) => void,
    customEndpoint?: string,
    dimensions?: { cols?: number; rows?: number }
  ): Promise<OperationResult> {
    return this.streamOperation(`/api/v1/containers/${encodeURIComponent(id)}/pull`, onChunk, customEndpoint, dimensions);
  }

  public async composeUp(
    name: string,
    onChunk?: (text: string) => void,
    customEndpoint?: string,
    dimensions?: { cols?: number; rows?: number }
  ): Promise<OperationResult> {
    return this.streamOperation(`/api/v1/stacks/${encodeURIComponent(name)}/up`, onChunk, customEndpoint, dimensions);
  }

  public async composeDown(
    name: string,
    onChunk?: (text: string) => void,
    customEndpoint?: string,
    dimensions?: { cols?: number; rows?: number }
  ): Promise<OperationResult> {
    return this.streamOperation(`/api/v1/stacks/${encodeURIComponent(name)}/down`, onChunk, customEndpoint, dimensions);
  }

  public async composeRestart(
    name: string,
    service?: string,
    onChunk?: (text: string) => void,
    customEndpoint?: string,
    dimensions?: { cols?: number; rows?: number }
  ): Promise<OperationResult> {
    const q = service ? `?service=${encodeURIComponent(service)}` : '';
    return this.streamOperation(`/api/v1/stacks/${encodeURIComponent(name)}/restart${q}`, onChunk, customEndpoint, dimensions);
  }

  public async composePull(
    name: string,
    onChunk?: (text: string) => void,
    customEndpoint?: string,
    dimensions?: { cols?: number; rows?: number }
  ): Promise<OperationResult> {
    return this.streamOperation(`/api/v1/stacks/${encodeURIComponent(name)}/pull`, onChunk, customEndpoint, dimensions);
  }
  public getContainerLogsUrl(
    id: string,
    params: { follow?: boolean; tail?: string; timestamps?: boolean; since?: string } = {},
    customEndpoint?: string
  ): string {
    const searchParams = new URLSearchParams();
    searchParams.set('stream', 'sse');
    if (params.follow !== undefined) searchParams.set('follow', String(params.follow));
    if (params.tail) searchParams.set('tail', params.tail);
    if (params.timestamps !== undefined) searchParams.set('timestamps', String(params.timestamps));
    if (params.since) searchParams.set('since', params.since);

    const path = `/api/v1/containers/${encodeURIComponent(id)}/logs?${searchParams.toString()}`;
    return this.resolveUrl(path, customEndpoint);
  }

  // --- Networks ---
  public async getNetworks(customEndpoint?: string, options?: RequestOptions): Promise<DockerNetwork[]> {
    return this.request<DockerNetwork[]>('/api/v1/networks', { method: 'GET', ...options }, customEndpoint);
  }

  public async getNetwork(id: string, customEndpoint?: string, options?: RequestOptions): Promise<DockerNetwork> {
    return this.request<DockerNetwork>(`/api/v1/networks/${encodeURIComponent(id)}`, { method: 'GET', ...options }, customEndpoint);
  }

  // --- Volumes ---
  public async getVolumes(customEndpoint?: string, options?: RequestOptions): Promise<DockerVolume[]> {
    const res = await this.request<any>('/api/v1/volumes', { method: 'GET', ...options }, customEndpoint);
    if (Array.isArray(res)) return res;
    if (res && Array.isArray(res.Volumes)) return res.Volumes;
    return [];
  }

  public async getVolume(name: string, customEndpoint?: string, options?: RequestOptions): Promise<DockerVolume> {
    return this.request<DockerVolume>(`/api/v1/volumes/${encodeURIComponent(name)}`, { method: 'GET', ...options }, customEndpoint);
  }

  // --- Images ---
  public async getImages(customEndpoint?: string, options?: RequestOptions): Promise<DockerImage[]> {
    return this.request<DockerImage[]>('/api/v1/images', { method: 'GET', ...options }, customEndpoint);
  }

  public async getImage(id: string, customEndpoint?: string, options?: RequestOptions): Promise<any> {
    return this.request<any>(`/api/v1/images/${encodeURIComponent(id)}`, { method: 'GET', ...options }, customEndpoint);
  }

  // --- Auth ---
  public async getAuthStatus(customEndpoint?: string, options?: RequestOptions): Promise<AuthStatus> {
    return this.request<AuthStatus>('/api/v1/auth/me', { method: 'GET', ...options }, customEndpoint);
  }

  public async login(password: string, customEndpoint?: string, options?: RequestOptions): Promise<{ status: string }> {
    return this.request<{ status: string }>(
      '/api/v1/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
        ...options,
      },
      customEndpoint
    );
  }

  public async logout(customEndpoint?: string, options?: RequestOptions): Promise<{ status: string }> {
    return this.request<{ status: string }>(
      '/api/v1/auth/logout',
      {
        method: 'POST',
        ...options,
      },
      customEndpoint
    );
  }

  public async changePassword(
    currentPassword: string,
    newPassword: string,
    customEndpoint?: string,
    options?: RequestOptions
  ): Promise<{ status: string }> {
    return this.request<{ status: string }>(
      '/api/v1/auth/change-password',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
        ...options,
      },
      customEndpoint
    );
  }

  // --- Events ---
  public getEventsEventSource(customEndpoint?: string): EventSource {
    const url = this.resolveUrl('/api/v1/events', customEndpoint);
    return new EventSource(url);
  }

  // --- Policies ---
  public async getPolicies(customEndpoint?: string, options?: RequestOptions): Promise<PolicyListResponse> {
    return this.request<PolicyListResponse>('/api/policies', { method: 'GET', ...options }, customEndpoint);
  }

  public async getPolicy(id: string, customEndpoint?: string, options?: RequestOptions): Promise<PolicyRule> {
    return this.request<PolicyRule>(`/api/policies/${encodeURIComponent(id)}`, { method: 'GET', ...options }, customEndpoint);
  }

  public async createPolicy(
    ruleOrTemplate: Partial<PolicyRule> & { template_id?: string },
    customEndpoint?: string,
    options?: RequestOptions
  ): Promise<PolicyRule> {
    return this.request<PolicyRule>(
      '/api/policies',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ruleOrTemplate),
        ...options,
      },
      customEndpoint
    );
  }

  public async updatePolicy(
    id: string,
    rule: Partial<PolicyRule>,
    customEndpoint?: string,
    options?: RequestOptions
  ): Promise<PolicyRule> {
    return this.request<PolicyRule>(
      `/api/policies/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(rule),
        ...options,
      },
      customEndpoint
    );
  }

  public async deletePolicy(id: string, customEndpoint?: string, options?: RequestOptions): Promise<{ status: string; id: string }> {
    return this.request<{ status: string; id: string }>(
      `/api/policies/${encodeURIComponent(id)}`,
      { method: 'DELETE', ...options },
      customEndpoint
    );
  }

  public async reviewPolicy(
    req: { stack_name?: string; compose_yaml: string },
    options?: RequestOptions
  ): Promise<PolicyReviewResult> {
    return this.request<PolicyReviewResult>(
      `/api/policy/review`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req),
        ...options,
      },
      '' // local origin
    );
  }

  public async applyPolicy(
    req: { compose_yaml: string; rule_id: string; service_name?: string; target?: string },
    options?: RequestOptions
  ): Promise<{ patched_yaml: string; patch_snippet: string }> {
    return this.request<{ patched_yaml: string; patch_snippet: string }>(
      `/api/policy/apply`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req),
        ...options,
      },
      '' // local origin
    );
  }

  public async validateCompose(
    composeYaml: string,
    options?: RequestOptions
  ): Promise<{ valid: boolean; error?: string }> {
    return this.request<{ valid: boolean; error?: string }>(
      `/api/compose/validate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ compose_yaml: composeYaml }),
        ...options,
      },
      '' // local origin
    );
  }
}

export const api = new ApiService();


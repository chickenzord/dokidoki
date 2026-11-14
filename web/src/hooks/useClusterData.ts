import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../services/api';
import {
  Node,
  ClusterStack,
  StackDetail,
  ClusterContainer,
  CreateStackRequest,
  StackFilesResponse,
  EnrichedContainerInspect,
  ContainerComposeResponse,
  ClusterStacksResult,
  ClusterContainersResult,
  UnreachableNode,
  ClusterNetwork,
  ClusterNetworksResult,
  ClusterVolume,
  ClusterVolumesResult,
  ClusterImage,
  ClusterImagesResult,
  DockerNetwork,
  DockerVolume,
  PolicyListResponse,
  PolicyRule,
} from '../types';

export function getNodeEndpoint(node: Node): string {
  if (node.is_self) {
    return '';
  }
  return `/api/v1/nodes/${encodeURIComponent(node.id)}/proxy`;
}

export const CLUSTER_NODE_TIMEOUT_MS = 3500;

export function useNodesQuery() {
  return useQuery({
    queryKey: ['nodes'],
    queryFn: () => api.getNodes(undefined, { timeout: CLUSTER_NODE_TIMEOUT_MS }),
    refetchInterval: 10000,
  });
}

export function useAddNodeMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (address: string) => {
      return api.addNode(address);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['nodes'] });
      queryClient.invalidateQueries({ queryKey: ['cluster-stacks'] });
      queryClient.invalidateQueries({ queryKey: ['cluster-containers'] });
    },
  });
}

export function useDeleteNodeMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (nodeId: string) => {
      return api.deleteNode(nodeId);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['nodes'] });
      queryClient.invalidateQueries({ queryKey: ['cluster-stacks'] });
      queryClient.invalidateQueries({ queryKey: ['cluster-containers'] });
    },
  });
}

export function useClusterStacksQuery(selectedHostId?: string | null) {
  const { data: nodes = [], isLoading: nodesLoading } = useNodesQuery();

  return useQuery({
    queryKey: ['cluster-stacks', selectedHostId ?? 'all'],
    queryFn: async (): Promise<ClusterStacksResult> => {
      const isAllNodes = !selectedHostId || selectedHostId === 'all';

      // When querying for all nodes, filter out offline nodes to avoid stalling on dead peers
      const filteredNodes = isAllNodes
        ? nodes.filter((n) => n.status !== 'offline')
        : nodes.filter((n) => n.id === selectedHostId);

      // If nodes list is empty or no valid nodes match, fall back to self if available, or bootstrap local host
      const targetNodes = filteredNodes.length > 0
        ? filteredNodes
        : (isAllNodes && nodes.some((n) => n.is_self))
          ? nodes.filter((n) => n.is_self)
          : [{ id: 'local', name: 'Local Host', addresses: [], status: 'alive' as const, version: '', is_self: true }];

      const results = await Promise.allSettled(
        targetNodes.map(async (node) => {
          // If remote node has no reachable address, do not attempt query or fallback to local
          if (!node.is_self && (!node.addresses || node.addresses.length === 0)) {
            throw new Error(`Node ${node.name} has no reachable IP or address`);
          }
          const endpoint = getNodeEndpoint(node);
          const rawAddress = node.addresses?.[0];
          const stacks = await api.getStacks(endpoint, undefined, { timeout: CLUSTER_NODE_TIMEOUT_MS });
          return stacks.map((s) => ({
            ...s,
            hostId: node.id,
            hostName: node.name,
            hostEndpoint: endpoint,
            hostAddress: rawAddress,
            hostReadOnly: node.read_only,
          }));
        })
      );

      const allStacks: ClusterStack[] = [];
      const unreachableNodes: UnreachableNode[] = [];

      results.forEach((res, index) => {
        const node = targetNodes[index];
        if (res.status === 'fulfilled') {
          allStacks.push(...res.value);
        } else {
          console.warn('Failed to fetch stacks for node:', node.name, res.reason);
          unreachableNodes.push({
            id: node.id,
            name: node.name,
            error: res.reason?.message || String(res.reason),
          });
        }
      });

      return { items: allStacks, unreachableNodes };
    },
    enabled: !nodesLoading,
    refetchInterval: 10000,
  });
}

export function useClusterContainersQuery(selectedHostId?: string | null) {
  const { data: nodes = [], isLoading: nodesLoading } = useNodesQuery();

  return useQuery({
    queryKey: ['cluster-containers', selectedHostId ?? 'all'],
    queryFn: async (): Promise<ClusterContainersResult> => {
      const isAllNodes = !selectedHostId || selectedHostId === 'all';

      // When querying for all nodes, filter out offline nodes to avoid stalling on dead peers
      const filteredNodes = isAllNodes
        ? nodes.filter((n) => n.status !== 'offline')
        : nodes.filter((n) => n.id === selectedHostId);

      // If nodes list is empty or no valid nodes match, fall back to self if available, or bootstrap local host
      const targetNodes = filteredNodes.length > 0
        ? filteredNodes
        : (isAllNodes && nodes.some((n) => n.is_self))
          ? nodes.filter((n) => n.is_self)
          : [{ id: 'local', name: 'Local Host', addresses: [], status: 'alive' as const, version: '', is_self: true }];

      const results = await Promise.allSettled(
        targetNodes.map(async (node) => {
          // If remote node has no reachable address, do not attempt query or fallback to local
          if (!node.is_self && (!node.addresses || node.addresses.length === 0)) {
            throw new Error(`Node ${node.name} has no reachable IP or address`);
          }
          const endpoint = getNodeEndpoint(node);
          const rawAddress = node.addresses?.[0];
          const containers = await api.getContainers(endpoint, undefined, { timeout: CLUSTER_NODE_TIMEOUT_MS });
          return containers.map((c) => ({
            ...c,
            hostId: node.id,
            hostName: node.name,
            hostEndpoint: endpoint,
            hostAddress: rawAddress,
            hostReadOnly: node.read_only,
          }));
        })
      );

      const allContainers: ClusterContainer[] = [];
      const unreachableNodes: UnreachableNode[] = [];

      results.forEach((res, index) => {
        const node = targetNodes[index];
        if (res.status === 'fulfilled') {
          allContainers.push(...res.value);
        } else {
          console.warn('Failed to fetch containers for node:', node.name, res.reason);
          unreachableNodes.push({
            id: node.id,
            name: node.name,
            error: res.reason?.message || String(res.reason),
          });
        }
      });

      return { items: allContainers, unreachableNodes };
    },
    enabled: !nodesLoading,
    refetchInterval: 10000,
  });
}

export function useStackDetailQuery(hostEndpoint: string, stackName: string, enabled = true) {
  return useQuery<StackDetail>({
    queryKey: ['stack-detail', hostEndpoint, stackName],
    queryFn: () => api.getStack(stackName, hostEndpoint),
    enabled: Boolean(stackName) && enabled,
    refetchInterval: 5000,
  });
}

export function useStackFilesQuery(
  hostEndpoint: string,
  stackName: string,
  options?: { enabled?: boolean; read?: boolean }
) {
  const isEnabled = (options?.enabled !== undefined ? options.enabled : true) && Boolean(stackName);
  return useQuery({
    queryKey: ['stack-files', hostEndpoint, stackName, options?.read ?? false],
    queryFn: async (): Promise<StackFilesResponse> => {
      return api.getStackFiles(stackName, options?.read, hostEndpoint);
    },
    enabled: isEnabled,
  });
}

export function useReadStackFilesMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      stackName,
      hostEndpoint,
    }: {
      stackName: string;
      hostEndpoint?: string;
    }) => {
      return api.getStackFiles(stackName, true, hostEndpoint);
    },
    onSuccess: (data, variables) => {
      queryClient.setQueryData(
        ['stack-files', variables.hostEndpoint || '', variables.stackName, true],
        data
      );
    },
  });
}

export function useContainerInspectQuery(hostEndpoint: string, containerId: string) {
  return useQuery({
    queryKey: ['container-inspect', hostEndpoint, containerId],
    queryFn: async (): Promise<EnrichedContainerInspect> => {
      return api.inspectContainer(containerId, hostEndpoint);
    },
    enabled: Boolean(containerId),
  });
}

export function useContainerComposeQuery(hostEndpoint: string, containerId: string) {
  return useQuery({
    queryKey: ['container-compose', hostEndpoint, containerId],
    queryFn: async (): Promise<ContainerComposeResponse> => {
      return api.getContainerCompose(containerId, hostEndpoint);
    },
    enabled: Boolean(containerId),
  });
}

export function useCreateStackMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ data, hostEndpoint }: { data: CreateStackRequest; hostEndpoint?: string }) => {
      return api.createStack(data, hostEndpoint);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cluster-stacks'] });
      queryClient.invalidateQueries({ queryKey: ['cluster-containers'] });
      queryClient.invalidateQueries({ queryKey: ['stack-files'] });
    },
  });
}

export function useUpdateStackMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      name,
      data,
      hostEndpoint,
    }: {
      name: string;
      data: CreateStackRequest;
      hostEndpoint?: string;
    }) => {
      return api.updateStack(name, data, hostEndpoint);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cluster-stacks'] });
      queryClient.invalidateQueries({ queryKey: ['cluster-containers'] });
      queryClient.invalidateQueries({ queryKey: ['stack-files'] });
    },
  });
}

export function useStackContainersQuery(hostEndpoint: string, stackName: string) {
  return useQuery({
    queryKey: ['stack-containers', hostEndpoint, stackName],
    queryFn: async (): Promise<ClusterContainer[]> => {
      const containers = await api.getContainers(hostEndpoint, stackName);
      return containers.map((c) => ({
        ...c,
        hostId: '',
        hostName: '',
        hostEndpoint,
      }));
    },
    enabled: Boolean(stackName),
    refetchInterval: 10000,
  });
}

export function useClusterNetworksQuery(selectedHostId?: string | null) {
  const { data: nodes = [], isLoading: nodesLoading } = useNodesQuery();

  return useQuery({
    queryKey: ['cluster-networks', selectedHostId ?? 'all'],
    queryFn: async (): Promise<ClusterNetworksResult> => {
      const isAllNodes = !selectedHostId || selectedHostId === 'all';

      const filteredNodes = isAllNodes
        ? nodes.filter((n) => n.status !== 'offline')
        : nodes.filter((n) => n.id === selectedHostId);

      const targetNodes = filteredNodes.length > 0
        ? filteredNodes
        : (isAllNodes && nodes.some((n) => n.is_self))
          ? nodes.filter((n) => n.is_self)
          : [{ id: 'local', name: 'Local Host', addresses: [], status: 'alive' as const, version: '', is_self: true }];

      const results = await Promise.allSettled(
        targetNodes.map(async (node) => {
          if (!node.is_self && (!node.addresses || node.addresses.length === 0)) {
            throw new Error(`Node ${node.name} has no reachable IP or address`);
          }
          const endpoint = getNodeEndpoint(node);
          const rawAddress = node.addresses?.[0];
          const networks = await api.getNetworks(endpoint, { timeout: CLUSTER_NODE_TIMEOUT_MS });
          return networks.map((net) => {
            const rawId = net.Id || net.ID || '';
            return {
              ...net,
              Id: rawId,
              ID: rawId,
              hostId: node.id,
              hostName: node.name,
              hostEndpoint: endpoint,
              hostAddress: rawAddress,
              hostReadOnly: node.read_only,
            };
          });
        })
      );

      const allNetworks: ClusterNetwork[] = [];
      const unreachableNodes: UnreachableNode[] = [];

      results.forEach((res, index) => {
        const node = targetNodes[index];
        if (res.status === 'fulfilled') {
          allNetworks.push(...res.value);
        } else {
          console.warn('Failed to fetch networks for node:', node.name, res.reason);
          unreachableNodes.push({
            id: node.id,
            name: node.name,
            error: res.reason?.message || String(res.reason),
          });
        }
      });

      return { items: allNetworks, unreachableNodes };
    },
    enabled: !nodesLoading,
    refetchInterval: 10000,
  });
}

export function useNetworkDetailQuery(hostEndpoint: string, networkId: string, enabled = true) {
  return useQuery<DockerNetwork>({
    queryKey: ['network-detail', hostEndpoint, networkId],
    queryFn: () => api.getNetwork(networkId, hostEndpoint),
    enabled: Boolean(networkId) && enabled,
    refetchInterval: 10000,
  });
}

export function useClusterVolumesQuery(selectedHostId?: string | null) {
  const { data: nodes = [], isLoading: nodesLoading } = useNodesQuery();

  return useQuery({
    queryKey: ['cluster-volumes', selectedHostId ?? 'all'],
    queryFn: async (): Promise<ClusterVolumesResult> => {
      const isAllNodes = !selectedHostId || selectedHostId === 'all';

      const filteredNodes = isAllNodes
        ? nodes.filter((n) => n.status !== 'offline')
        : nodes.filter((n) => n.id === selectedHostId);

      const targetNodes = filteredNodes.length > 0
        ? filteredNodes
        : (isAllNodes && nodes.some((n) => n.is_self))
          ? nodes.filter((n) => n.is_self)
          : [{ id: 'local', name: 'Local Host', addresses: [], status: 'alive' as const, version: '', is_self: true }];

      const results = await Promise.allSettled(
        targetNodes.map(async (node) => {
          if (!node.is_self && (!node.addresses || node.addresses.length === 0)) {
            throw new Error(`Node ${node.name} has no reachable IP or address`);
          }
          const endpoint = getNodeEndpoint(node);
          const rawAddress = node.addresses?.[0];
          const volumes = await api.getVolumes(endpoint, { timeout: CLUSTER_NODE_TIMEOUT_MS });
          return volumes.map((vol) => ({
            ...vol,
            hostId: node.id,
            hostName: node.name,
            hostEndpoint: endpoint,
            hostAddress: rawAddress,
            hostReadOnly: node.read_only,
          }));
        })
      );

      const allVolumes: ClusterVolume[] = [];
      const unreachableNodes: UnreachableNode[] = [];

      results.forEach((res, index) => {
        const node = targetNodes[index];
        if (res.status === 'fulfilled') {
          allVolumes.push(...res.value);
        } else {
          console.warn('Failed to fetch volumes for node:', node.name, res.reason);
          unreachableNodes.push({
            id: node.id,
            name: node.name,
            error: res.reason?.message || String(res.reason),
          });
        }
      });

      return { items: allVolumes, unreachableNodes };
    },
    enabled: !nodesLoading,
    refetchInterval: 10000,
  });
}

export function useVolumeDetailQuery(hostEndpoint: string, volumeName: string, enabled = true) {
  return useQuery<DockerVolume>({
    queryKey: ['volume-detail', hostEndpoint, volumeName],
    queryFn: () => api.getVolume(volumeName, hostEndpoint),
    enabled: Boolean(volumeName) && enabled,
    refetchInterval: 10000,
  });
}

export function useClusterImagesQuery(selectedHostId?: string | null) {
  const { data: nodes = [], isLoading: nodesLoading } = useNodesQuery();

  return useQuery({
    queryKey: ['cluster-images', selectedHostId ?? 'all'],
    queryFn: async (): Promise<ClusterImagesResult> => {
      const isAllNodes = !selectedHostId || selectedHostId === 'all';

      const filteredNodes = isAllNodes
        ? nodes.filter((n) => n.status !== 'offline')
        : nodes.filter((n) => n.id === selectedHostId);

      const targetNodes = filteredNodes.length > 0
        ? filteredNodes
        : (isAllNodes && nodes.some((n) => n.is_self))
          ? nodes.filter((n) => n.is_self)
          : [{ id: 'local', name: 'Local Host', addresses: [], status: 'alive' as const, version: '', is_self: true }];

      const results = await Promise.allSettled(
        targetNodes.map(async (node) => {
          if (!node.is_self && (!node.addresses || node.addresses.length === 0)) {
            throw new Error(`Node ${node.name} has no reachable IP or address`);
          }
          const endpoint = getNodeEndpoint(node);
          const rawAddress = node.addresses?.[0];
          const images = await api.getImages(endpoint, { timeout: CLUSTER_NODE_TIMEOUT_MS });
          return images.map((img) => {
            const rawId = img.Id || img.ID || '';
            return {
              ...img,
              Id: rawId,
              ID: rawId,
              hostId: node.id,
              hostName: node.name,
              hostEndpoint: endpoint,
              hostAddress: rawAddress,
              hostReadOnly: node.read_only,
            };
          });
        })
      );

      const allImages: ClusterImage[] = [];
      const unreachableNodes: UnreachableNode[] = [];

      results.forEach((res, index) => {
        const node = targetNodes[index];
        if (res.status === 'fulfilled') {
          allImages.push(...res.value);
        } else {
          console.warn('Failed to fetch images for node:', node.name, res.reason);
          unreachableNodes.push({
            id: node.id,
            name: node.name,
            error: res.reason?.message || String(res.reason),
          });
        }
      });

      return { items: allImages, unreachableNodes };
    },
    enabled: !nodesLoading,
    refetchInterval: 10000,
  });
}

export function useImageDetailQuery(hostEndpoint: string, imageId: string, enabled = true) {
  return useQuery<any>({
    queryKey: ['image-detail', hostEndpoint, imageId],
    queryFn: () => api.getImage(imageId, hostEndpoint),
    enabled: Boolean(imageId) && enabled,
    refetchInterval: 10000,
  });
}

// --- Policies Queries & Mutations ---

export function usePoliciesQuery(customEndpoint?: string) {
  return useQuery<PolicyListResponse>({
    queryKey: ['policies', customEndpoint || 'default'],
    queryFn: () => api.getPolicies(customEndpoint),
    refetchInterval: 15000,
  });
}

export function useCreatePolicyMutation(customEndpoint?: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ruleOrTemplate: Partial<PolicyRule> & { template_id?: string }) =>
      api.createPolicy(ruleOrTemplate, customEndpoint),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['policies'] });
      queryClient.invalidateQueries({ queryKey: ['stack-policy-review'] });
    },
  });
}

export function useUpdatePolicyMutation(customEndpoint?: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, rule }: { id: string; rule: Partial<PolicyRule> }) =>
      api.updatePolicy(id, rule, customEndpoint),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['policies'] });
      queryClient.invalidateQueries({ queryKey: ['stack-policy-review'] });
    },
  });
}

export function useDeletePolicyMutation(customEndpoint?: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deletePolicy(id, customEndpoint),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['policies'] });
      queryClient.invalidateQueries({ queryKey: ['stack-policy-review'] });
    },
  });
}

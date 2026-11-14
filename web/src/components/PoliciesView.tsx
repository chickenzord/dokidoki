import React, { useState, useMemo } from 'react';
import {
  usePoliciesQuery,
  useCreatePolicyMutation,
  useUpdatePolicyMutation,
  useDeletePolicyMutation,
} from '../hooks/useClusterData';
import { PolicyRule, PolicyTemplate } from '../types';
import { PolicyTemplateGalleryDialog } from './PolicyTemplateGalleryDialog';
import { PolicyRuleEditDialog } from './PolicyRuleEditDialog';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { Input } from './ui/input';
import {
  Shield,
  Plus,
  Sparkles,
  Edit2,
  Trash2,
  AlertTriangle,
  AlertOctagon,
  Info,
  Loader2,
  Search,
  Wrench,
} from 'lucide-react';

interface PoliciesViewProps {
  customEndpoint?: string;
}

export const PoliciesView: React.FC<PoliciesViewProps> = ({ customEndpoint }) => {
  const { data, isLoading, error } = usePoliciesQuery(customEndpoint);
  const createPolicyMutation = useCreatePolicyMutation(customEndpoint);
  const updatePolicyMutation = useUpdatePolicyMutation(customEndpoint);
  const deletePolicyMutation = useDeletePolicyMutation(customEndpoint);

  const [searchQuery, setSearchQuery] = useState('');
  const [templateGalleryOpen, setTemplateGalleryOpen] = useState(false);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [selectedRule, setSelectedRule] = useState<PolicyRule | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const rules = data?.rules ?? [];
  const templates = data?.templates ?? [];

  const filteredRules = useMemo(() => {
    if (!searchQuery.trim()) return rules;
    const q = searchQuery.toLowerCase();
    return rules.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q) ||
        r.description?.toLowerCase().includes(q) ||
        r.target.toLowerCase().includes(q)
    );
  }, [rules, searchQuery]);

  const handleToggleEnabled = async (rule: PolicyRule) => {
    await updatePolicyMutation.mutateAsync({
      id: rule.id,
      rule: {
        ...rule,
        enabled: !rule.enabled,
      },
    });
  };

  const handleOpenEdit = (rule: PolicyRule) => {
    setSelectedRule(rule);
    setEditDialogOpen(true);
  };

  const handleOpenCreate = () => {
    setSelectedRule(null);
    setEditDialogOpen(true);
  };

  const handleSaveRule = async (ruleData: PolicyRule) => {
    if (selectedRule) {
      await updatePolicyMutation.mutateAsync({
        id: ruleData.id,
        rule: ruleData,
      });
    } else {
      await createPolicyMutation.mutateAsync(ruleData);
    }
  };

  const handleDeleteRule = async (id: string) => {
    if (!window.confirm(`Are you sure you want to delete policy rule "${id}"?`)) {
      return;
    }
    setDeletingId(id);
    try {
      await deletePolicyMutation.mutateAsync(id);
    } finally {
      setDeletingId(null);
    }
  };

  const handleImportTemplate = async (template: PolicyTemplate) => {
    await createPolicyMutation.mutateAsync({
      template_id: template.id,
      ...template.rule,
    });
  };

  const renderSeverityBadge = (severity: string) => {
    switch (severity) {
      case 'error':
        return (
          <Badge variant="outline" className="text-[10px] bg-rose-950/50 text-rose-300 border-rose-800/60 font-mono uppercase flex items-center gap-1">
            <AlertOctagon className="w-2.5 h-2.5 text-rose-400" />
            Error
          </Badge>
        );
      case 'warn':
        return (
          <Badge variant="outline" className="text-[10px] bg-amber-950/50 text-amber-300 border-amber-800/60 font-mono uppercase flex items-center gap-1">
            <AlertTriangle className="w-2.5 h-2.5 text-amber-400" />
            Warn
          </Badge>
        );
      default:
        return (
          <Badge variant="outline" className="text-[10px] bg-blue-950/50 text-blue-300 border-blue-800/60 font-mono uppercase flex items-center gap-1">
            <Info className="w-2.5 h-2.5 text-blue-400" />
            Info
          </Badge>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* Header and Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-rose-500" />
            <h1 className="text-xl font-bold tracking-tight text-white">Policies</h1>
            <Badge variant="outline" className="text-[11px] bg-slate-800 text-slate-300 border-slate-700 font-mono">
              {rules.length} active rule{rules.length === 1 ? '' : 's'}
            </Badge>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Enforce configuration guardrails, security standards, and automated remediation on Docker Compose stacks.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setTemplateGalleryOpen(true)}
            className="h-8 text-xs bg-slate-900 border-slate-700 text-slate-200 hover:text-white hover:bg-slate-800 flex items-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5 text-rose-400" />
            <span>Template Gallery</span>
          </Button>

          <Button
            size="sm"
            onClick={handleOpenCreate}
            className="h-8 text-xs bg-rose-600 hover:bg-rose-500 text-white font-medium flex items-center gap-1.5 shadow-sm"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Rule</span>
          </Button>
        </div>
      </div>

      {/* Filter and Search */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search policies by name, id, or target..."
            className="h-8 pl-8 text-xs bg-slate-950 border-slate-800 text-slate-200 focus:ring-rose-500 rounded-md"
          />
        </div>
      </div>

      {/* Main Content List */}
      {isLoading ? (
        <div className="p-12 text-center text-xs text-slate-400 flex flex-col items-center justify-center gap-2">
          <Loader2 className="w-6 h-6 animate-spin text-rose-500" />
          <span>Loading policy rules...</span>
        </div>
      ) : error ? (
        <div className="p-8 border border-rose-900/60 rounded-xl text-center text-xs text-rose-300 bg-rose-950/20">
          <AlertTriangle className="w-5 h-5 text-rose-400 mx-auto mb-2" />
          Failed to load policy rules. Please check backend configuration.
        </div>
      ) : filteredRules.length === 0 ? (
        <div className="p-12 border border-slate-800 rounded-xl text-center text-xs text-slate-400 bg-slate-900/30 space-y-3">
          <Shield className="w-8 h-8 text-slate-600 mx-auto" />
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-slate-300">No Policy Rules Installed</h3>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              Get started by importing recommended rules from the template gallery, or create your own custom policy.
            </p>
          </div>
          <Button
            size="sm"
            onClick={() => setTemplateGalleryOpen(true)}
            className="h-8 text-xs bg-rose-600 hover:bg-rose-500 text-white font-medium"
          >
            <Sparkles className="w-3.5 h-3.5 mr-1.5" />
            Browse Template Gallery
          </Button>
        </div>
      ) : (
        <div className="border border-slate-800 rounded-xl overflow-hidden bg-slate-950/40 divide-y divide-slate-800/80">
          {filteredRules.map((rule) => {
            const isDeleting = deletingId === rule.id;
            return (
              <div
                key={rule.id}
                className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors hover:bg-slate-900/40 ${
                  !rule.enabled ? 'opacity-60 bg-slate-950/80' : ''
                }`}
              >
                {/* Left: Info & Description */}
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="text-sm font-semibold text-white tracking-tight">
                      {rule.name}
                    </span>
                    {renderSeverityBadge(rule.severity)}
                    <span className="text-[11px] font-mono text-slate-400 bg-slate-900 px-1.5 py-0.5 rounded border border-slate-800">
                      {rule.id}
                    </span>
                    <span className="text-[10px] font-mono text-slate-500">
                      Order: {rule.order}
                    </span>
                  </div>

                  <p className="text-xs text-slate-400 leading-relaxed">
                    {rule.description || 'No description provided.'}
                  </p>

                  <div className="flex items-center gap-3 pt-1 text-[11px] text-slate-500 font-mono flex-wrap">
                    <span>Target: <span className="text-slate-400">{rule.target}</span></span>
                    <span>Conditions: <span className="text-slate-400">{rule.conditions?.length || 0}</span></span>
                    {rule.fix ? (
                      <span className="text-emerald-400 flex items-center gap-1 font-sans text-[11px]">
                        <Wrench className="w-3 h-3" /> Auto-fix available ({rule.fix.action})
                      </span>
                    ) : (
                      <span className="text-slate-500">Inspection only</span>
                    )}
                  </div>
                </div>

                {/* Right: Actions & Toggle */}
                <div className="flex items-center gap-3 self-end sm:self-center flex-shrink-0">
                  {/* ON / OFF Toggle Switch */}
                  <div className="flex items-center gap-2 pr-2 border-r border-slate-800">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={rule.enabled}
                      onClick={() => handleToggleEnabled(rule)}
                      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-1 focus:ring-rose-500 ${
                        rule.enabled ? 'bg-emerald-600' : 'bg-slate-700'
                      }`}
                      title={rule.enabled ? 'Disable rule' : 'Enable rule'}
                    >
                      <span
                        className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                          rule.enabled ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                    <span className="text-[11px] font-mono text-slate-400 w-8">
                      {rule.enabled ? 'ON' : 'OFF'}
                    </span>
                  </div>

                  {/* Edit button */}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleOpenEdit(rule)}
                    className="h-7 px-2 text-xs text-slate-400 hover:text-white hover:bg-slate-800"
                    title="Edit rule definition"
                  >
                    <Edit2 className="w-3.5 h-3.5 mr-1" />
                    Edit
                  </Button>

                  {/* Delete button */}
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={isDeleting}
                    onClick={() => handleDeleteRule(rule.id)}
                    className="h-7 px-2 text-xs text-slate-400 hover:text-rose-400 hover:bg-rose-950/30"
                    title="Delete rule"
                  >
                    {isDeleting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-500" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Template Gallery Modal */}
      <PolicyTemplateGalleryDialog
        isOpen={templateGalleryOpen}
        onClose={() => setTemplateGalleryOpen(false)}
        templates={templates}
        onImport={handleImportTemplate}
        isLoading={createPolicyMutation.isPending}
      />

      {/* Edit Rule Dialog */}
      <PolicyRuleEditDialog
        isOpen={editDialogOpen}
        onClose={() => setEditDialogOpen(false)}
        rule={selectedRule}
        onSave={handleSaveRule}
        isLoading={createPolicyMutation.isPending || updatePolicyMutation.isPending}
      />
    </div>
  );
};

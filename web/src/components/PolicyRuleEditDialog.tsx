import React, { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from './ui/dialog';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { CodeEditor } from './CodeEditor';
import { PolicyRule, PolicySeverity } from '../types';
import { Shield, AlertCircle } from 'lucide-react';

interface PolicyRuleEditDialogProps {
  isOpen: boolean;
  onClose: () => void;
  rule: PolicyRule | null; // null means create new from scratch
  onSave: (ruleData: PolicyRule) => Promise<void>;
  isLoading?: boolean;
}

const DEFAULT_NEW_RULE: PolicyRule = {
  id: '',
  name: '',
  description: '',
  enabled: true,
  order: 100,
  severity: 'warn',
  target: '$.services.*',
  conditions: [
    {
      path: 'restart',
      operator: 'equals',
      value: 'unless-stopped',
      message: 'Restart policy should be unless-stopped',
    },
  ],
  fix: {
    action: 'merge',
    patch: {
      restart: 'unless-stopped',
    },
  },
};

export const PolicyRuleEditDialog: React.FC<PolicyRuleEditDialogProps> = ({
  isOpen,
  onClose,
  rule,
  onSave,
  isLoading = false,
}) => {
  const isEditing = Boolean(rule);
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [severity, setSeverity] = useState<PolicySeverity>('warn');
  const [order, setOrder] = useState<number>(100);
  const [target, setTarget] = useState('$.services.*');
  const [jsonConfig, setJsonConfig] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);

  useEffect(() => {
    if (rule) {
      setId(rule.id);
      setName(rule.name);
      setDescription(rule.description || '');
      setSeverity(rule.severity || 'warn');
      setOrder(rule.order || 100);
      setTarget(rule.target || '$.services.*');
      setJsonConfig(
        JSON.stringify(
          {
            target: rule.target,
            include: rule.include,
            exclude: rule.exclude,
            conditions: rule.conditions || [],
            fix: rule.fix,
          },
          null,
          2
        )
      );
    } else {
      setId('');
      setName('');
      setDescription('');
      setSeverity('warn');
      setOrder(100);
      setTarget('$.services.*');
      setJsonConfig(
        JSON.stringify(
          {
            target: DEFAULT_NEW_RULE.target,
            conditions: DEFAULT_NEW_RULE.conditions,
            fix: DEFAULT_NEW_RULE.fix,
          },
          null,
          2
        )
      );
    }
    setParseError(null);
  }, [rule, isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setParseError(null);

    const cleanId = id.trim();
    const cleanName = name.trim();
    if (!cleanId) {
      setParseError('Rule ID is required.');
      return;
    }
    if (!cleanName) {
      setParseError('Rule Name is required.');
      return;
    }

    try {
      const parsedConfig = JSON.parse(jsonConfig || '{}');
      const updatedRule: PolicyRule = {
        id: cleanId,
        name: cleanName,
        description: description.trim(),
        enabled: rule ? rule.enabled : true,
        order: Number(order) || 100,
        severity,
        target: parsedConfig.target || target,
        include: parsedConfig.include,
        exclude: parsedConfig.exclude,
        conditions: Array.isArray(parsedConfig.conditions) ? parsedConfig.conditions : [],
        fix: parsedConfig.fix,
      };

      await onSave(updatedRule);
      onClose();
    } catch (err: unknown) {
      setParseError('Invalid JSON format: ' + (err instanceof Error ? err.message : String(err)));
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl bg-slate-900 border-slate-800 text-slate-100 max-h-[90vh] flex flex-col">
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <DialogHeader>
            <div className="flex items-center gap-2">
              <Shield className="w-5 h-5 text-rose-400" />
              <div>
                <DialogTitle className="text-base font-semibold text-white">
                  {isEditing ? `Edit Rule: ${rule?.name}` : 'Create Policy Rule'}
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-400">
                  Configure evaluation target, conditions, and optional automated remediation fixes.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto space-y-4 py-3">
            {parseError && (
              <div className="p-3 bg-rose-950/40 border border-rose-800/60 rounded-lg text-rose-300 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
                <span>{parseError}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-300">Rule ID</label>
                <Input
                  value={id}
                  onChange={(e) => setId(e.target.value)}
                  placeholder="e.g. restart-policy"
                  disabled={isEditing}
                  className="h-8 text-xs bg-slate-950 border-slate-800 text-slate-200 font-mono focus:ring-rose-500"
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-300">Name</label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Require Restart Policy"
                  className="h-8 text-xs bg-slate-950 border-slate-800 text-slate-200 focus:ring-rose-500"
                  required
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-slate-300">Description</label>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief summary of what this policy enforces"
                className="h-8 text-xs bg-slate-950 border-slate-800 text-slate-200 focus:ring-rose-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-300">Severity</label>
                <select
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as PolicySeverity)}
                  className="w-full h-8 px-2.5 text-xs bg-slate-950 border border-slate-800 rounded-md text-slate-200 focus:outline-none focus:ring-1 focus:ring-rose-500"
                >
                  <option value="info">Info</option>
                  <option value="warn">Warn</option>
                  <option value="error">Error</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-300">Evaluation Order</label>
                <Input
                  type="number"
                  value={order}
                  onChange={(e) => setOrder(parseInt(e.target.value, 10) || 0)}
                  placeholder="100"
                  className="h-8 text-xs bg-slate-950 border-slate-800 text-slate-200 font-mono focus:ring-rose-500"
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-medium text-slate-300">
                  Conditions &amp; Fix Specification (JSON)
                </label>
                <span className="text-[10px] text-slate-500 font-mono">
                  target, conditions, fix, include/exclude
                </span>
              </div>
              <div className="border border-slate-800 rounded-lg overflow-hidden">
                <CodeEditor
                  value={jsonConfig}
                  onChange={setJsonConfig}
                  filename="policy-rule.json"
                  readOnly={false}
                  minHeight="180px"
                  maxHeight="320px"
                />
              </div>
            </div>
          </div>

          <DialogFooter className="border-t border-slate-800/80 pt-3 gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={onClose}
              className="text-xs text-slate-400 hover:text-white"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={isLoading}
              className="text-xs bg-rose-600 hover:bg-rose-500 text-white font-medium"
            >
              {isLoading ? 'Saving...' : isEditing ? 'Save Changes' : 'Create Rule'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

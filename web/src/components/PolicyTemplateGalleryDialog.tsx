import React, { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from './ui/dialog';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { CodeEditor } from './CodeEditor';
import { PolicyRule, PolicyTemplate } from '../types';
import { Sparkles, Shield, AlertTriangle, Info, AlertOctagon, Check } from 'lucide-react';

interface PolicyTemplateGalleryDialogProps {
  isOpen: boolean;
  onClose: () => void;
  templates: PolicyTemplate[];
  onImport: (template: PolicyTemplate, customRule?: PolicyRule) => Promise<void>;
  isLoading?: boolean;
}

export const PolicyTemplateGalleryDialog: React.FC<PolicyTemplateGalleryDialogProps> = ({
  isOpen,
  onClose,
  templates,
  onImport,
  isLoading = false,
}) => {
  const [selectedTemplate, setSelectedTemplate] = useState<PolicyTemplate | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  const handleSelect = (tmpl: PolicyTemplate) => {
    setSelectedTemplate(tmpl);
    setPreviewOpen(true);
  };

  const handleConfirmImport = async () => {
    if (!selectedTemplate) return;
    await onImport(selectedTemplate);
    setPreviewOpen(false);
    onClose();
  };

  const getSeverityBadge = (severity: string) => {
    switch (severity) {
      case 'error':
        return (
          <Badge variant="outline" className="text-[10px] bg-rose-950/50 text-rose-300 border-rose-800/60 uppercase font-mono flex items-center gap-1">
            <AlertOctagon className="w-2.5 h-2.5 text-rose-400" />
            Error
          </Badge>
        );
      case 'warn':
        return (
          <Badge variant="outline" className="text-[10px] bg-amber-950/50 text-amber-300 border-amber-800/60 uppercase font-mono flex items-center gap-1">
            <AlertTriangle className="w-2.5 h-2.5 text-amber-400" />
            Warn
          </Badge>
        );
      default:
        return (
          <Badge variant="outline" className="text-[10px] bg-blue-950/50 text-blue-300 border-blue-800/60 uppercase font-mono flex items-center gap-1">
            <Info className="w-2.5 h-2.5 text-blue-400" />
            Info
          </Badge>
        );
    }
  };

  return (
    <>
      <Dialog open={isOpen && !previewOpen} onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="max-w-2xl bg-slate-900 border-slate-800 text-slate-100 max-h-[85vh] flex flex-col">
          <DialogHeader>
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-rose-500/10 border border-rose-500/20 flex items-center justify-center">
                <Sparkles className="w-4 h-4 text-rose-400" />
              </div>
              <div>
                <DialogTitle className="text-base font-semibold text-white">Policy Template Gallery</DialogTitle>
                <DialogDescription className="text-xs text-slate-400">
                  Select a pre-built best-practice policy rule to enforce in your Docker compose stacks.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto py-2 space-y-3">
            {templates.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No templates available.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5">
                {templates.map((tmpl) => (
                  <div
                    key={tmpl.id}
                    onClick={() => handleSelect(tmpl)}
                    className="p-3.5 rounded-lg border border-slate-800 bg-slate-950/50 hover:bg-slate-850/80 hover:border-slate-700 transition-all cursor-pointer group flex items-start justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-200 group-hover:text-white">
                          {tmpl.name}
                        </span>
                        {getSeverityBadge(tmpl.severity)}
                        <span className="text-[10px] text-slate-500 font-mono">
                          {tmpl.id}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        {tmpl.description}
                      </p>
                      <div className="flex items-center gap-3 pt-1 text-[11px] text-slate-500 font-mono">
                        <span>Target: {tmpl.rule.target}</span>
                        {tmpl.rule.fix && (
                          <span className="text-emerald-400/90 font-sans text-[10px] flex items-center gap-1">
                            <Check className="w-2.5 h-2.5" /> Auto-fixable
                          </span>
                        )}
                      </div>
                    </div>

                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs bg-slate-800/80 group-hover:bg-rose-600 group-hover:text-white group-hover:border-rose-500 text-slate-200 border-slate-700 flex-shrink-0 transition-colors"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelect(tmpl);
                      }}
                    >
                      Use Template
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <DialogFooter className="border-t border-slate-800/80 pt-3">
            <Button
              size="sm"
              variant="ghost"
              onClick={onClose}
              className="text-xs text-slate-400 hover:text-white"
            >
              Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Preview and Confirm Dialog */}
      <Dialog open={previewOpen} onOpenChange={(open) => !open && setPreviewOpen(false)}>
        <DialogContent className="max-w-2xl bg-slate-900 border-slate-800 text-slate-100 max-h-[90vh] flex flex-col">
          <DialogHeader>
            <div className="flex items-center gap-2">
              <Shield className="w-5 h-5 text-rose-400" />
              <div>
                <DialogTitle className="text-base font-semibold text-white">
                  Import Policy: {selectedTemplate?.name}
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-400">
                  Review the rule configuration JSON before adding to your policy engine.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          {selectedTemplate && (
            <div className="flex-1 overflow-y-auto space-y-3 py-2">
              <div className="p-3 bg-slate-950/60 border border-slate-800 rounded-lg space-y-1.5 text-xs text-slate-300">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-200">{selectedTemplate.name}</span>
                  {getSeverityBadge(selectedTemplate.severity)}
                </div>
                <p className="text-slate-400">{selectedTemplate.description}</p>
              </div>

              <div className="border border-slate-800 rounded-lg overflow-hidden">
                <div className="px-3 py-1.5 bg-slate-950 border-b border-slate-800 text-[11px] font-mono text-slate-400">
                  Rule Definition
                </div>
                <CodeEditor
                  value={JSON.stringify(selectedTemplate.rule, null, 2)}
                  filename="rule.json"
                  readOnly={true}
                  minHeight="180px"
                  maxHeight="320px"
                />
              </div>
            </div>
          )}

          <DialogFooter className="border-t border-slate-800/80 pt-3 gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setPreviewOpen(false);
              }}
              className="text-xs text-slate-400 hover:text-white"
            >
              Back
            </Button>
            <Button
              size="sm"
              onClick={handleConfirmImport}
              disabled={isLoading}
              className="text-xs bg-rose-600 hover:bg-rose-500 text-white font-medium"
            >
              {isLoading ? 'Importing...' : 'Add Policy Rule'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

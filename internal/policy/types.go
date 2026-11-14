package policy

// Severity represents the severity level of a policy rule.
type Severity string

const (
	SeverityInfo  Severity = "info"
	SeverityWarn  Severity = "warn"
	SeverityError Severity = "error"
)

// ConditionOperator defines condition matching operators.
type ConditionOperator string

const (
	OpExists    ConditionOperator = "exists"
	OpNotExists ConditionOperator = "not_exists"
	OpEquals    ConditionOperator = "equals"
	OpNotEquals ConditionOperator = "not_equals"
	OpNotEmpty  ConditionOperator = "not_empty"
	OpMatches   ConditionOperator = "matches"
)

// FixAction defines how an automated fix is applied.
type FixAction string

const (
	ActionMerge  FixAction = "merge"
	ActionSet    FixAction = "set"
	ActionDelete FixAction = "delete"
)

// Condition defines a check evaluated against target nodes.
type Condition struct {
	Path     string            `json:"path" yaml:"path"`
	Operator ConditionOperator `json:"operator" yaml:"operator"`
	Value    any               `json:"value,omitempty" yaml:"value,omitempty"`
	Message  string            `json:"message" yaml:"message"`
}

// ScopeInclude defines inclusion filters for stacks and services.
type ScopeInclude struct {
	Stacks   []string `json:"stacks,omitempty" yaml:"stacks,omitempty"`
	Services []string `json:"services,omitempty" yaml:"services,omitempty"`
}

// ScopeExclude defines exclusion filters for stacks, services, and labels.
type ScopeExclude struct {
	Stacks   []string          `json:"stacks,omitempty" yaml:"stacks,omitempty"`
	Services []string          `json:"services,omitempty" yaml:"services,omitempty"`
	Labels   map[string]string `json:"labels,omitempty" yaml:"labels,omitempty"`
}

// Fix defines an automated remediation rule.
type Fix struct {
	Action FixAction      `json:"action" yaml:"action"`
	Patch  map[string]any `json:"patch,omitempty" yaml:"patch,omitempty"`
}

// Rule defines a single policy rule.
type Rule struct {
	ID          string        `json:"id" yaml:"id"`
	Name        string        `json:"name" yaml:"name"`
	Description string        `json:"description" yaml:"description"`
	Enabled     bool          `json:"enabled" yaml:"enabled"`
	Order       int           `json:"order" yaml:"order"`
	Severity    Severity      `json:"severity" yaml:"severity"`
	Target      string        `json:"target" yaml:"target"`
	Include     *ScopeInclude `json:"include,omitempty" yaml:"include,omitempty"`
	Exclude     *ScopeExclude `json:"exclude,omitempty" yaml:"exclude,omitempty"`
	Conditions  []Condition   `json:"conditions" yaml:"conditions"`
	Fix         *Fix          `json:"fix,omitempty" yaml:"fix,omitempty"`
}

// Finding represents a violation detected by the evaluator.
type Finding struct {
	RuleID       string   `json:"rule_id"`
	RuleName     string   `json:"rule_name"`
	Severity     Severity `json:"severity"`
	Message      string   `json:"message"`
	Target       string   `json:"target"`        // Resolved target path or service name
	ServiceName  string   `json:"service_name"`  // Target service if applicable
	Line         int      `json:"line"`          // 1-based line number in YAML
	Column       int      `json:"column"`        // 1-based column number in YAML
	CanFix       bool     `json:"can_fix"`
	PatchPreview string   `json:"patch_preview,omitempty"` // YAML snippet of the proposed fix
}

// ReviewResult represents the result of evaluating compose YAML.
type ReviewResult struct {
	StackName string    `json:"stack_name"`
	Findings  []Finding `json:"findings"`
	Passed    bool      `json:"passed"`
}

// Template represents a starter policy template.
type Template struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Description string   `json:"description"`
	Severity    Severity `json:"severity"`
	Rule        Rule     `json:"rule"`
}

// ApplyRequest represents a request to apply a policy fix.
type ApplyRequest struct {
	ComposeYAML string `json:"compose_yaml,omitempty"`
	RuleID      string `json:"rule_id"`
	ServiceName string `json:"service_name,omitempty"`
	Target      string `json:"target,omitempty"`
}

// ApplyResponse represents the result of applying a fix.
type ApplyResponse struct {
	PatchedYAML  string `json:"patched_yaml"`
	PatchSnippet string `json:"patch_snippet"`
}

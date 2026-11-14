package policy_test

import (
	"testing"

	"github.com/chickenzord/dokidoki/internal/policy"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gopkg.in/yaml.v3"
)

const sampleCompose = `version: "3.8"
# Main services section
services:
  web:
    image: nginx:latest
    container_name: my-nginx
    restart: "no"
    labels:
      dokidoki.ignore: "true"
  api:
    image: node:18
    # needs logging
    logging:
      driver: syslog
`

func TestTemplates(t *testing.T) {
	templates, err := policy.ListTemplates()
	require.NoError(t, err)
	assert.GreaterOrEqual(t, len(templates), 4)

	ids := make(map[string]bool)
	for _, tmpl := range templates {
		ids[tmpl.ID] = true
		assert.NotEmpty(t, tmpl.Name)
		assert.NotEmpty(t, tmpl.Description)
	}

	assert.True(t, ids["log-rotation"])
	assert.True(t, ids["restart-policy"])
	assert.True(t, ids["require-network"])
	assert.True(t, ids["prevent-hardcoded-container-name"])

	t1, err := policy.GetTemplate("restart-policy")
	require.NoError(t, err)
	assert.Equal(t, "restart-policy", t1.ID)

	_, err = policy.GetTemplate("non-existent")
	assert.Error(t, err)
}

func TestStoreCRUD(t *testing.T) {
	tmpDir := t.TempDir()
	store := policy.NewStore(tmpDir)

	rules, err := store.ListRules()
	require.NoError(t, err)
	assert.Empty(t, rules)

	r1 := policy.Rule{
		ID:          "rule-1",
		Name:        "Rule One",
		Description: "First rule",
		Enabled:     true,
		Order:       20,
		Severity:    policy.SeverityWarn,
		Target:      "$.services.*",
	}

	err = store.SaveRule(r1)
	require.NoError(t, err)

	got, err := store.GetRule("rule-1")
	require.NoError(t, err)
	assert.Equal(t, "Rule One", got.Name)
	assert.True(t, got.Enabled)

	// Toggle
	disabled := false
	got, err = store.ToggleRule("rule-1", &disabled)
	require.NoError(t, err)
	assert.False(t, got.Enabled)

	got, err = store.ToggleRule("rule-1", nil)
	require.NoError(t, err)
	assert.True(t, got.Enabled)

	// Ordering
	r2 := policy.Rule{
		ID:          "rule-0",
		Name:        "Rule Zero",
		Description: "Zero rule",
		Enabled:     true,
		Order:       10,
		Severity:    policy.SeverityError,
	}
	require.NoError(t, store.SaveRule(r2))

	list, err := store.ListRules()
	require.NoError(t, err)
	require.Len(t, list, 2)
	assert.Equal(t, "rule-0", list[0].ID)
	assert.Equal(t, "rule-1", list[1].ID)

	// Delete
	require.NoError(t, store.DeleteRule("rule-0"))
	list, err = store.ListRules()
	require.NoError(t, err)
	assert.Len(t, list, 1)

	err = store.DeleteRule("rule-0")
	assert.ErrorIs(t, err, policy.ErrNotFound)
}

func TestEvaluatorConditions(t *testing.T) {
	var doc yaml.Node
	err := yaml.Unmarshal([]byte(sampleCompose), &doc)
	require.NoError(t, err)

	targets := policy.FindTargets(&doc, "$.services.*")
	require.Len(t, targets, 2)

	var webNode, apiNode *yaml.Node
	for _, target := range targets {
		if target.ServiceName == "web" {
			webNode = target.Node
		}
		if target.ServiceName == "api" {
			apiNode = target.Node
		}
	}
	require.NotNil(t, webNode)
	require.NotNil(t, apiNode)

	// Exists
	condExists := policy.Condition{Path: "container_name", Operator: policy.OpExists}
	passed, _ := policy.EvaluateCondition(webNode, condExists)
	assert.True(t, passed)
	passed, _ = policy.EvaluateCondition(apiNode, condExists)
	assert.False(t, passed)

	// Not exists
	condNotExists := policy.Condition{Path: "container_name", Operator: policy.OpNotExists}
	passed, _ = policy.EvaluateCondition(webNode, condNotExists)
	assert.False(t, passed)
	passed, _ = policy.EvaluateCondition(apiNode, condNotExists)
	assert.True(t, passed)

	// Equals
	condEquals := policy.Condition{Path: "restart", Operator: policy.OpEquals, Value: "no"}
	passed, _ = policy.EvaluateCondition(webNode, condEquals)
	assert.True(t, passed)

	// Matches
	condMatches := policy.Condition{Path: "image", Operator: policy.OpMatches, Value: "^nginx:.*"}
	passed, _ = policy.EvaluateCondition(webNode, condMatches)
	assert.True(t, passed)

	// Not empty
	condNotEmpty := policy.Condition{Path: "logging", Operator: policy.OpNotEmpty}
	passed, _ = policy.EvaluateCondition(apiNode, condNotEmpty)
	assert.True(t, passed)
}

func TestEvaluatorScope(t *testing.T) {
	rule := policy.Rule{
		Include: &policy.ScopeInclude{
			Stacks:   []string{"prod-*", "staging"},
			Services: []string{"web*"},
		},
		Exclude: &policy.ScopeExclude{
			Stacks:   []string{"staging"},
			Labels:   map[string]string{"dokidoki.ignore": "true"},
		},
	}

	// prod-stack + web service with no ignore label -> should match
	assert.True(t, policy.CheckScope(rule, "prod-stack", "web", nil))

	// prod-stack + web service with ignore label -> should be excluded
	assert.False(t, policy.CheckScope(rule, "prod-stack", "web", map[string]string{"dokidoki.ignore": "true"}))

	// dev-stack -> not included
	assert.False(t, policy.CheckScope(rule, "dev-stack", "web", nil))

	// staging -> explicitly excluded
	assert.False(t, policy.CheckScope(rule, "staging", "web", nil))
}

func TestEvaluateComposeAndFixer(t *testing.T) {
	rules := []policy.Rule{
		{
			ID:          "restart-check",
			Name:        "Require restart policy",
			Enabled:     true,
			Severity:    policy.SeverityError,
			Target:      "$.services.*",
			Conditions: []policy.Condition{
				{
					Path:     "restart",
					Operator: policy.OpMatches,
					Value:    "^(always|unless-stopped)$",
					Message:  "Restart policy must be always or unless-stopped",
				},
			},
			Fix: &policy.Fix{
				Action: policy.ActionMerge,
				Patch: map[string]any{
					"restart": "unless-stopped",
				},
			},
		},
		{
			ID:          "no-container-name",
			Name:        "No container name",
			Enabled:     true,
			Severity:    policy.SeverityWarn,
			Target:      "$.services.*",
			Conditions: []policy.Condition{
				{
					Path:     "container_name",
					Operator: policy.OpNotExists,
					Message:  "container_name is forbidden",
				},
			},
			Fix: &policy.Fix{
				Action: policy.ActionDelete,
				Patch: map[string]any{
					"container_name": "",
				},
			},
		},
	}

	result, err := policy.EvaluateCompose(sampleCompose, "mystack", rules)
	require.NoError(t, err)
	assert.False(t, result.Passed)
	assert.NotEmpty(t, result.Findings)

	// Check findings line numbers
	for _, f := range result.Findings {
		assert.Greater(t, f.Line, 0)
		assert.True(t, f.CanFix)
		assert.NotEmpty(t, f.PatchPreview)
	}

	// Test Fixer - Merge restart
	applyResp, err := policy.ApplyFix(sampleCompose, &rules[0], "web", "")
	require.NoError(t, err)
	assert.Contains(t, applyResp.PatchedYAML, "restart: unless-stopped")
	assert.Contains(t, applyResp.PatchedYAML, "# Main services section") // preserves comments

	// Test Fixer - Delete container_name
	applyResp2, err := policy.ApplyFix(applyResp.PatchedYAML, &rules[1], "web", "")
	require.NoError(t, err)
	assert.NotContains(t, applyResp2.PatchedYAML, "container_name: my-nginx")
	assert.Contains(t, applyResp2.PatchedYAML, "image: nginx:latest")
}

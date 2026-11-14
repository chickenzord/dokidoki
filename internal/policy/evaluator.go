package policy

import (
	"fmt"
	"reflect"
	"regexp"
	"strings"

	"gopkg.in/yaml.v3"
)

// CheckScope determines if a stack and service should be evaluated under rule's Include and Exclude scopes.
func CheckScope(rule Rule, stackName, serviceName string, serviceLabels map[string]string) bool {
	// 1. Check Include
	if rule.Include != nil {
		if len(rule.Include.Stacks) > 0 && !MatchAnyGlob(rule.Include.Stacks, stackName) {
			return false
		}
		if len(rule.Include.Services) > 0 && serviceName != "" && !MatchAnyGlob(rule.Include.Services, serviceName) {
			return false
		}
	}

	// 2. Check Exclude
	if rule.Exclude != nil {
		if len(rule.Exclude.Stacks) > 0 && MatchAnyGlob(rule.Exclude.Stacks, stackName) {
			return false
		}
		if len(rule.Exclude.Services) > 0 && serviceName != "" && MatchAnyGlob(rule.Exclude.Services, serviceName) {
			return false
		}
		if len(rule.Exclude.Labels) > 0 && len(serviceLabels) > 0 {
			for k, v := range rule.Exclude.Labels {
				if actualVal, ok := serviceLabels[k]; ok {
					if v == "" || v == "*" || actualVal == v {
						return false
					}
				}
			}
		}
	}

	return true
}

// EvaluateCondition evaluates a single condition against a target YAML node.
// Returns (passed bool, matchedNode *yaml.Node).
func EvaluateCondition(targetNode *yaml.Node, cond Condition) (bool, *yaml.Node) {
	node := FindChildNode(targetNode, cond.Path)

	switch cond.Operator {
	case OpExists:
		return node != nil, node

	case OpNotExists:
		return node == nil, targetNode

	case OpNotEmpty:
		if node == nil {
			return false, targetNode
		}
		switch node.Kind {
		case yaml.SequenceNode:
			return len(node.Content) > 0, node
		case yaml.MappingNode:
			return len(node.Content) > 0, node
		case yaml.ScalarNode:
			return strings.TrimSpace(node.Value) != "", node
		default:
			return false, node
		}

	case OpEquals:
		if node == nil {
			return false, targetNode
		}
		nodeVal := NodeToValue(node)
		return valuesEqual(nodeVal, cond.Value), node

	case OpNotEquals:
		if node == nil {
			return true, targetNode
		}
		nodeVal := NodeToValue(node)
		return !valuesEqual(nodeVal, cond.Value), node

	case OpMatches:
		if node == nil {
			return false, targetNode
		}
		pattern := fmt.Sprintf("%v", cond.Value)
		re, err := regexp.Compile(pattern)
		if err != nil {
			return false, node
		}
		// Match against string value or scalar value
		nodeStr := node.Value
		if nodeStr == "" && node.Kind == yaml.ScalarNode {
			nodeStr = fmt.Sprintf("%v", NodeToValue(node))
		}
		return re.MatchString(nodeStr), node

	default:
		return false, node
	}
}

// valuesEqual checks for loose equality between arbitrary YAML unmarshaled types (e.g. ints vs float64, string equality).
func valuesEqual(a, b any) bool {
	if a == nil && b == nil {
		return true
	}
	if a == nil || b == nil {
		return false
	}

	// Direct reflect equality
	if reflect.DeepEqual(a, b) {
		return true
	}

	// String representations
	strA := strings.TrimSpace(fmt.Sprintf("%v", a))
	strB := strings.TrimSpace(fmt.Sprintf("%v", b))
	if strA == strB {
		return true
	}

	// Numeric comparisons
	numA, okA := toFloat64(a)
	numB, okB := toFloat64(b)
	if okA && okB {
		return numA == numB
	}

	return false
}

func toFloat64(val any) (float64, bool) {
	switch v := val.(type) {
	case int:
		return float64(v), true
	case int8:
		return float64(v), true
	case int16:
		return float64(v), true
	case int32:
		return float64(v), true
	case int64:
		return float64(v), true
	case uint:
		return float64(v), true
	case uint8:
		return float64(v), true
	case uint16:
		return float64(v), true
	case uint32:
		return float64(v), true
	case uint64:
		return float64(v), true
	case float32:
		return float64(v), true
	case float64:
		return v, true
	default:
		return 0, false
	}
}

// EvaluateCompose parses compose YAML and evaluates it against rules.
func EvaluateCompose(composeContent string, stackName string, rules []Rule) (*ReviewResult, error) {
	var docNode yaml.Node
	if err := yaml.Unmarshal([]byte(composeContent), &docNode); err != nil {
		return nil, fmt.Errorf("parse compose yaml: %w", err)
	}

	res := &ReviewResult{
		StackName: stackName,
		Findings:  make([]Finding, 0),
		Passed:    true,
	}

	for _, rule := range rules {
		if !rule.Enabled {
			continue
		}

		targets := FindTargets(&docNode, rule.Target)
		for _, target := range targets {
			labels := ExtractLabels(target.Node)
			if !CheckScope(rule, stackName, target.ServiceName, labels) {
				continue
			}

			// Check all conditions for this target
			var failedMessages []string
			var firstMatchedNode *yaml.Node

			for _, cond := range rule.Conditions {
				passed, matchedNode := EvaluateCondition(target.Node, cond)
				if !passed {
					failedMessages = append(failedMessages, cond.Message)
					if firstMatchedNode == nil && matchedNode != nil {
						firstMatchedNode = matchedNode
					}
				}
			}

			// If any condition failed, report one finding for this target
			if len(failedMessages) > 0 {
				res.Passed = false

				line := 1
				col := 1
				if firstMatchedNode != nil && firstMatchedNode.Line > 0 {
					line = firstMatchedNode.Line
					col = firstMatchedNode.Column
				} else if target.KeyNode != nil && target.KeyNode.Line > 0 {
					line = target.KeyNode.Line
					col = target.KeyNode.Column
				} else if target.Node != nil && target.Node.Line > 0 {
					line = target.Node.Line
					col = target.Node.Column
				}

				var patchPreview string
				canFix := rule.Fix != nil
				if canFix {
					patchPreview = FormatPatchSnippet(rule.Fix)
				}

				res.Findings = append(res.Findings, Finding{
					RuleID:       rule.ID,
					RuleName:     rule.Name,
					Severity:     rule.Severity,
					Message:      strings.Join(failedMessages, "; "),
					Target:       target.Path,
					ServiceName:  target.ServiceName,
					Line:         line,
					Column:       col,
					CanFix:       canFix,
					PatchPreview: patchPreview,
				})
			}
		}
	}

	return res, nil
}

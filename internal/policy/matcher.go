package policy

import (
	"fmt"
	"path/filepath"
	"regexp"
	"strings"

	"gopkg.in/yaml.v3"
)

// MatchGlob tests whether name matches pattern with wildcard '*' support.
func MatchGlob(pattern, name string) bool {
	if pattern == "" || pattern == "*" {
		return true
	}
	matched, err := filepath.Match(pattern, name)
	if err == nil && matched {
		return true
	}
	// Fallback to simple regex if filepath.Match failed or had special chars
	reg := "^" + strings.ReplaceAll(regexp.QuoteMeta(pattern), "\\*", ".*") + "$"
	m, err := regexp.MatchString(reg, name)
	return err == nil && m
}

// MatchAnyGlob checks if name matches any pattern in patterns.
func MatchAnyGlob(patterns []string, name string) bool {
	if len(patterns) == 0 {
		return false
	}
	for _, p := range patterns {
		if MatchGlob(p, name) {
			return true
		}
	}
	return false
}

// TargetMatch represents a resolved target YAML node with its service name and context path.
type TargetMatch struct {
	ServiceName string
	Path        string
	Node        *yaml.Node
	KeyNode     *yaml.Node
}

// FindTargets resolves target JSONPath/expressions like "$.services.*" or "$.services" in yaml.Node root.
func FindTargets(root *yaml.Node, targetExpr string) []TargetMatch {
	if root == nil {
		return nil
	}

	doc := root
	if doc.Kind == yaml.DocumentNode && len(doc.Content) > 0 {
		doc = doc.Content[0]
	}

	if doc.Kind != yaml.MappingNode {
		return nil
	}

	// Normalize target expression
	targetExpr = strings.TrimSpace(targetExpr)
	if targetExpr == "" || targetExpr == "$.services.*" || targetExpr == "services.*" {
		return findServiceTargets(doc)
	}

	if targetExpr == "$" || targetExpr == "$.*" {
		return []TargetMatch{{
			ServiceName: "",
			Path:        "$",
			Node:        doc,
			KeyNode:     nil,
		}}
	}

	// Support arbitrary dot-separated paths e.g. "$.services.web" or "services"
	cleanExpr := strings.TrimPrefix(targetExpr, "$.")
	parts := strings.Split(cleanExpr, ".")
	return resolvePathWildcard(doc, parts, "")
}

func findServiceTargets(doc *yaml.Node) []TargetMatch {
	var matches []TargetMatch
	for i := 0; i < len(doc.Content); i += 2 {
		keyNode := doc.Content[i]
		valNode := doc.Content[i+1]
		if keyNode.Value == "services" && valNode.Kind == yaml.MappingNode {
			for j := 0; j < len(valNode.Content); j += 2 {
				svcKey := valNode.Content[j]
				svcVal := valNode.Content[j+1]
				matches = append(matches, TargetMatch{
					ServiceName: svcKey.Value,
					Path:        fmt.Sprintf("$.services.%s", svcKey.Value),
					Node:        svcVal,
					KeyNode:     svcKey,
				})
			}
			break
		}
	}
	return matches
}

func resolvePathWildcard(node *yaml.Node, parts []string, currentPath string) []TargetMatch {
	if len(parts) == 0 {
		return []TargetMatch{{
			ServiceName: "",
			Path:        currentPath,
			Node:        node,
		}}
	}

	if node.Kind != yaml.MappingNode {
		return nil
	}

	part := parts[0]
	remaining := parts[1:]

	var matches []TargetMatch
	for i := 0; i < len(node.Content); i += 2 {
		k := node.Content[i]
		v := node.Content[i+1]

		if part == "*" || MatchGlob(part, k.Value) {
			childPath := currentPath
			if childPath == "" {
				childPath = "$." + k.Value
			} else {
				childPath = childPath + "." + k.Value
			}

			if len(remaining) == 0 {
				matches = append(matches, TargetMatch{
					ServiceName: k.Value,
					Path:        childPath,
					Node:        v,
					KeyNode:     k,
				})
			} else {
				matches = append(matches, resolvePathWildcard(v, remaining, childPath)...)
			}
		}
	}

	return matches
}

// FindChildNode locates a descendant yaml.Node by dot-separated path relative to parent.
func FindChildNode(parent *yaml.Node, dotPath string) *yaml.Node {
	if parent == nil {
		return nil
	}

	dotPath = strings.TrimPrefix(dotPath, "$.")
	if dotPath == "" {
		return parent
	}

	parts := strings.Split(dotPath, ".")
	curr := parent
	for _, part := range parts {
		if curr.Kind != yaml.MappingNode {
			return nil
		}
		var found *yaml.Node
		for i := 0; i < len(curr.Content); i += 2 {
			k := curr.Content[i]
			v := curr.Content[i+1]
			if k.Value == part {
				found = v
				break
			}
		}
		if found == nil {
			return nil
		}
		curr = found
	}

	return curr
}

// NodeToValue converts a yaml.Node AST to a Go native interface{} value.
func NodeToValue(node *yaml.Node) any {
	if node == nil {
		return nil
	}
	var val any
	if err := node.Decode(&val); err != nil {
		return nil
	}
	return val
}

// ExtractLabels extracts service labels from a service node.
func ExtractLabels(serviceNode *yaml.Node) map[string]string {
	labels := make(map[string]string)
	labelsNode := FindChildNode(serviceNode, "labels")
	if labelsNode == nil {
		return labels
	}

	switch labelsNode.Kind {
	case yaml.MappingNode:
		for i := 0; i < len(labelsNode.Content); i += 2 {
			k := labelsNode.Content[i].Value
			v := labelsNode.Content[i+1].Value
			labels[k] = v
		}
	case yaml.SequenceNode:
		for _, item := range labelsNode.Content {
			val := item.Value
			parts := strings.SplitN(val, "=", 2)
			if len(parts) == 2 {
				labels[strings.TrimSpace(parts[0])] = strings.TrimSpace(parts[1])
			} else if len(parts) == 1 {
				labels[strings.TrimSpace(parts[0])] = ""
			}
		}
	}

	return labels
}
